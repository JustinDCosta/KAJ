/**
 * Web Push: encryption (RFC 8291) and VAPID (RFC 8292) with WebCrypto.
 * Play services on Android accept the same requests as browsers, so Firebase isn't needed.
 */
import { fromBase64Url, toBase64Url, utf8 } from './crypto'

export interface PushTarget {
  endpoint: string
  /** Only needed for messages with content */
  p256dh?: string | null
  auth?: string | null
}

type Bytes = Uint8Array<ArrayBuffer>

const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

/** `fixed` is for the test vector from the RFC */
export async function encrypt(
  text: string,
  p256dh: string,
  auth: string,
  fixed?: { salt: Bytes; keys: CryptoKeyPair },
): Promise<Bytes> {
  const theirs = fromBase64Url(p256dh)
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const keys =
    fixed?.keys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer)
  const publicKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  // workers-types calls this field `$public`, but the runtime follows the standard
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, keys.privateKey, 256),
  )
  const secret = await hkdf(fromBase64Url(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32)
  const key = await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0') as Bytes, 16)
  const nonce = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0') as Bytes, 12)
  const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt'])
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(utf8(text), new Uint8Array([2])))
  const header = new Uint8Array(21)
  header.set(salt)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = ours.length
  return join(header, ours, new Uint8Array(sealed))
}

/** Public key for subscriptions */
export function publicKeyOf(privateJwk: string): string {
  const { x, y } = JSON.parse(privateJwk) as JsonWebKey
  return toBase64Url(join(new Uint8Array([4]), fromBase64Url(x!), fromBase64Url(y!)))
}

async function vapid(endpoint: string, privateJwk: string, contact: string): Promise<string> {
  const part = (o: object) => toBase64Url(utf8(JSON.stringify(o)))
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: contact,
  })}`
  const jwk = JSON.parse(privateJwk) as JsonWebKey
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x!, y: jwk.y!, d: jwk.d! },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(body))
  return `vapid t=${body}.${toBase64Url(signature)}, k=${publicKeyOf(privateJwk)}`
}

export type PushResult = 'sent' | 'gone' | 'failed'

export async function send(
  target: PushTarget,
  payload: object | null,
  options: { ttl: number; urgent: boolean; topic?: string },
  env: { VAPID_KEY: string; VAPID_CONTACT: string },
): Promise<PushResult> {
  const headers: Record<string, string> = {
    Authorization: await vapid(target.endpoint, env.VAPID_KEY, env.VAPID_CONTACT),
    TTL: String(options.ttl),
    Urgency: options.urgent ? 'high' : 'normal',
  }
  if (options.topic) headers.Topic = options.topic
  let body: Bytes | undefined
  if (payload && target.p256dh && target.auth) {
    body = await encrypt(JSON.stringify(payload), target.p256dh, target.auth)
    headers['Content-Encoding'] = 'aes128gcm'
    headers['Content-Type'] = 'application/octet-stream'
  }
  try {
    const res = await fetch(target.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) })
    await res.body?.cancel()
    if (res.ok) return 'sent'
    return res.status === 404 || res.status === 410 ? 'gone' : 'failed'
  } catch {
    return 'failed'
  }
}

/**
 * The addresses come from clients and the server sends requests to them.
 * Only known push services are allowed, so it can't be used to reach other hosts.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
]

export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && !url.port && !url.username && PUSH_HOSTS.some((h) => h.test(url.hostname))
  } catch {
    return false
  }
}
