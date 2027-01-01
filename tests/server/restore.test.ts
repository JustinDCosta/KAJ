import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { fromBase64Url, toBase64Url, utf8 } from '../../server/crypto'
import { Device, someone } from './client'

const ORIGIN = 'android:apk-key-hash:dGVzdC1jZXJ0'

// Minimal CBOR encoder for an attestation with format "none"
const head = (type: number, n: number) => (n < 24 ? [(type << 5) | n] : n < 256 ? [(type << 5) | 24, n] : [(type << 5) | 25, n >> 8, n & 255])
function cbor(v: unknown): number[] {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (typeof v === 'string') return [...head(3, utf8(v).length), ...utf8(v)]
  if (v instanceof Uint8Array) return [...head(2, v.length), ...v]
  const m = v as Map<unknown, unknown>
  return [...head(5, m.size), ...[...m].flatMap(([k, x]) => [...cbor(k), ...cbor(x)])]
}

/** Simulates the key that Android keeps for the app */
class PhoneKey {
  id = crypto.getRandomValues(new Uint8Array(16))
  keys!: CryptoKeyPair
  constructor(readonly origin = ORIGIN) {}

  private async authData(rpId: string, flags: number, rest: number[] = []) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(rpId)))
    return new Uint8Array([...hash, flags, 0, 0, 0, 0, ...rest])
  }
  private client = (type: string, challenge: string) =>
    utf8(JSON.stringify({ type, challenge, origin: this.origin, androidPackageName: 'com.aldrenstudios.kaj' }))

  async create(o: { challenge: string; rp: { id: string } }) {
    this.keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', this.keys.publicKey)) as ArrayBuffer)
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, raw.slice(1, 33)], [-3, raw.slice(33)]]))
    // User present and attested data, no user verification, like on a real phone
    const authData = await this.authData(o.rp.id, 0x41, [...new Uint8Array(16), 0, this.id.length, ...this.id, ...cose])
    const attestation = cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
    return {
      id: toBase64Url(this.id),
      rawId: toBase64Url(this.id),
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: toBase64Url(this.client('webauthn.create', o.challenge)), attestationObject: toBase64Url(new Uint8Array(attestation)) },
    }
  }

  async get(o: { challenge: string; rpId: string }) {
    const authData = await this.authData(o.rpId, 0x01)
    const client = this.client('webauthn.get', o.challenge)
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', client))
    const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, this.keys.privateKey, new Uint8Array([...authData, ...hash])))
    return {
      id: toBase64Url(this.id),
      rawId: toBase64Url(this.id),
      type: 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: toBase64Url(client), authenticatorData: toBase64Url(authData), signature: toBase64Url(der(raw)) },
    }
  }
}
function der(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array) => {
    let i = 0
    while (i < b.length - 1 && b[i] === 0) i++
    const t = Array.from(b.slice(i))
    return t[0]! & 0x80 ? [0, ...t] : t
  }
  const [r, s] = [int(raw.slice(0, 32)), int(raw.slice(32))]
  return new Uint8Array([0x30, r.length + s.length + 4, 2, r.length, ...r, 2, s.length, ...s])
}

type Options = { id: string; options: { challenge: string; rpId: string; rp: { id: string } } }

async function phoneWithKey(key = new PhoneKey()) {
  const phone = new Device('android')
  const email = someone()
  await phone.signUp(email)
  const { id, options } = await phone.json<Options>('/restore/options', {})
  const done = await phone.call('/restore/register', { id, response: await key.create(options) })
  return { phone, email, key, done }
}
async function signInWith(key: PhoneKey) {
  const fresh = new Device('android')
  const { id, options } = await fresh.json<Options>('/restore/challenge', {})
  const body = { id, response: await key.get(options), device: fresh.device }
  const out = await fresh.json<{ token?: string; email?: string }>('/restore/login', body)
  fresh.token = out.token ?? ''
  return { fresh, out, body }
}

describe('moving to a new phone', () => {
  it('signs in with nothing but the key that moved along', async () => {
    const { email, key, done } = await phoneWithKey()
    expect(done.status).toBe(200)
    const { fresh, out } = await signInWith(key)
    expect(out).toMatchObject({ status: 200, email })
    expect(await fresh.json('/me')).toMatchObject({ email })
  })

  it('accepts each challenge once', async () => {
    const { key } = await phoneWithKey()
    const { body } = await signInWith(key)
    expect((await new Device('android').call('/restore/login', body)).status).toBe(400)
  })

  it('refuses another app, another key and a forged signature', async () => {
    expect((await phoneWithKey(new PhoneKey('android:apk-key-hash:b3RoZXI'))).done.status).toBe(400)
    const { key } = await phoneWithKey()
    const stranger = new PhoneKey()
    await stranger.create({ challenge: 'x', rp: { id: 'x' } })
    expect((await signInWith(stranger)).out.status).toBe(401)
    stranger.id = key.id
    expect((await signInWith(stranger)).out.status).toBe(401)
  })

  it('dies with the sign-in it belongs to', async () => {
    const { phone, key } = await phoneWithKey()
    await phone.call('/auth/logout', {})
    expect((await signInWith(key)).out.status).toBe(401)
  })

  it('cannot be attached to somebody else’s account', async () => {
    const victim = new Device('android')
    await victim.signUp(someone())
    const attacker = new Device('android')
    await attacker.signUp(someone())
    const { id, options } = await victim.json<Options>('/restore/options', {})
    const key = new PhoneKey()
    expect((await attacker.call('/restore/register', { id, response: await key.create(options) })).status).toBe(400)
  })
})

it('cleans up what has expired', async () => {
  await env.DB.prepare('INSERT INTO challenges (id, user, expires) VALUES (?, NULL, ?)').bind('old', 1).run()
  const worker = (await import('../../server/index')).default
  await worker.scheduled({} as ScheduledController, env as never)
  expect(await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind('old').first()).toBeNull()
  expect(fromBase64Url('AAAA')).toHaveLength(3)
})
