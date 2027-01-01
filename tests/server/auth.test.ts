import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { network } from '../../server/gate'
import { create } from '../../src/core/record'
import { Device, HOST, salt, secret, someone } from './client'

const reminder = (id: string, title: string) =>
  create('reminder', id, { title, note: '', rule: { kind: 'someday', times: [] }, alert: 'ring', tags: [], snooze: null, paused: false, created: 1, deleted: false }, Date.now())

describe('accounts', () => {
  it('signs up, stays signed in, signs out', async () => {
    const web = new Device()
    const email = someone()
    expect((await web.signUp(` ${email.toUpperCase()} `)).status).toBe(200)
    expect(await web.json('/me')).toMatchObject({ status: 200, email })
    await web.call('/auth/logout', {})
    expect((await web.call('/me')).status).toBe(401)
  })

  it('keeps the cookie away from scripts and other sites', async () => {
    const web = new Device()
    const res = await web.call('/auth/signup', { email: someone(), salt: salt(), key: secret(), recovery: secret(), device: web.device })
    const cookie = res.headers.get('Set-Cookie')!
    for (const part of ['__Host-kaj=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) expect(cookie).toContain(part)
    expect(JSON.stringify(await res.json())).not.toContain('token')
  })

  it('refuses a wrong password and a taken email', async () => {
    const email = someone()
    const { key } = await new Device().signUp(email)
    expect(await new Device().signUp(email)).toMatchObject({ status: 409, error: 'email-taken' })
    expect(await new Device().logIn(email, secret())).toMatchObject({ status: 401, error: 'no-match' })
    expect((await new Device().logIn(email, key)).status).toBe(200)
  })

  it('does not reveal whether an email has an account', async () => {
    const email = someone()
    await new Device().signUp(email)
    const ask = (e: string) => new Device().json<{ salt: string; kdf: object }>('/auth/begin', { email: e })
    const real = await ask(email)
    const fake = await ask('nobody@example.com')
    expect(Object.keys(fake)).toEqual(Object.keys(real))
    expect(fake.kdf).toEqual(real.kdf)
    expect(fake.salt).toMatch(/^[A-Za-z0-9_-]{21}[AQgw]$/)
    expect((await ask('nobody@example.com')).salt).toBe(fake.salt)
    expect(await new Device().logIn('nobody@example.com', secret())).toMatchObject({ status: 401, error: 'no-match' })
  })

  it('stores nothing that could be used to sign in', async () => {
    const email = someone()
    const phone = new Device('android')
    const { key, recovery } = await phone.signUp(email)
    const dump = JSON.stringify([
      (await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).all()).results,
      (await env.DB.prepare('SELECT * FROM sessions').all()).results,
      (await env.DB.prepare('SELECT * FROM hits').all()).results,
    ])
    for (const s of [key, recovery, phone.token]) expect(dump).not.toContain(s)
  })

  it('keeps cookies for the web and tokens for the app', async () => {
    const phone = new Device('android')
    await phone.signUp(someone())
    expect(phone.token).toHaveLength(43)
    expect(phone.cookie).toBe('')
    const thief = new Device()
    thief.cookie = `__Host-kaj=${phone.token}`
    expect((await thief.call('/me')).status).toBe(401)
    const web = new Device()
    await web.signUp(someone())
    const other = new Device('android')
    other.token = web.cookie.split('=')[1]!
    expect((await other.call('/me')).status).toBe(401)
  })

  it('blocks changes that come from another site', async () => {
    const web = new Device()
    await web.signUp(someone())
    const res = await web.call('/auth/logout', {}, { headers: { Origin: 'https://evil.example' } })
    expect(res.status).toBe(403)
    expect((await web.call('/auth/logout', {}, { headers: { Origin: 'null' } })).status).toBe(403)
    expect((await web.call('/me')).status).toBe(200)
    expect((await web.call('/auth/logout', {}, { headers: { 'Content-Type': 'text/plain' } })).status).toBe(200)
  })

  it('answers the app across origins without allowing cookies', async () => {
    const phone = new Device('android')
    const pre = await phone.call('/sync', undefined, { method: 'OPTIONS' })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost')
    expect(pre.headers.get('Access-Control-Allow-Credentials')).toBeNull()
    const other = await phone.call('/config', undefined, { headers: { Origin: 'https://evil.example' } })
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('changing your mind', () => {
  it('a new password signs out every other device', async () => {
    const email = someone()
    const web = new Device()
    const phone = new Device('android')
    const { key } = await web.signUp(email)
    await phone.logIn(email, key)
    const next = secret()
    expect(await web.json('/auth/password', { key: secret(), salt: salt(), next })).toMatchObject({ status: 403 })
    expect((await web.call('/auth/password', { key, salt: salt(), next })).status).toBe(200)
    expect((await web.call('/me')).status).toBe(200)
    expect((await phone.call('/me')).status).toBe(401)
    expect((await phone.logIn(email, key)).status).toBe(401)
    expect((await phone.logIn(email, next)).status).toBe(200)
  })

  it('a recovery key works once and replaces the password', async () => {
    const email = someone()
    const web = new Device()
    const { key, recovery } = await web.signUp(email)
    const lost = new Device()
    const next = secret()
    const nextRecovery = secret()
    const body = { email, recovery, salt: salt(), key: next, nextRecovery, device: lost.device }
    expect((await lost.call('/auth/recover', { ...body, recovery: secret() })).status).toBe(401)
    expect((await lost.call('/auth/recover', body)).status).toBe(200)
    expect((await lost.call('/me')).status).toBe(200)
    expect((await web.call('/me')).status).toBe(401)
    expect((await new Device().logIn(email, key)).status).toBe(401)
    expect((await new Device().call('/auth/recover', body)).status).toBe(401)
  })

  it('lists devices and ends one from another', async () => {
    const email = someone()
    const web = new Device()
    const phone = new Device('android')
    const { key } = await web.signUp(email)
    await phone.logIn(email, key)
    const { sessions } = await web.json<{ sessions: { id: string; kind: string; current: boolean }[] }>('/auth/sessions')
    expect(sessions).toHaveLength(2)
    const other = sessions.find((s) => !s.current)!
    expect(other.kind).toBe('android')
    const stranger = new Device()
    await stranger.signUp(someone())
    expect((await stranger.call(`/auth/sessions/${other.id}/end`, {})).status).toBe(404)
    expect((await phone.call('/me')).status).toBe(200)
    expect((await web.call(`/auth/sessions/${other.id}/end`, {})).status).toBe(200)
    expect((await phone.call('/me')).status).toBe(401)
  })

  it('deleting the account removes everything', async () => {
    const email = someone()
    const web = new Device()
    const { key } = await web.signUp(email)
    await web.sync([reminder('a'.repeat(24), 'Secret plan')])
    expect((await web.call('/auth/delete-account', { key: secret() })).status).toBe(403)
    expect((await web.call('/auth/delete-account', { key })).status).toBe(200)
    expect((await web.call('/me')).status).toBe(401)
    expect(await new Device().logIn(email, key)).toMatchObject({ status: 401 })
    const again = new Device()
    await again.signUp(email)
    expect((await again.sync()).changes).toEqual([])
    const left = await env.DB.prepare('SELECT count(*) AS n FROM sessions WHERE user NOT IN (SELECT id FROM users)').first<{ n: number }>()
    expect(left!.n).toBe(0)
  })
})

it('finishes a deletion that broke off half-way', async () => {
  const email = someone()
  const web = new Device()
  const { key } = await web.signUp(email)
  await env.DB.prepare('UPDATE users SET doomed = 1 WHERE email = ?').bind(email).run()
  expect(await new Device().logIn(email, key)).toMatchObject({ status: 401, error: 'no-match' })
  const worker = (await import('../../server/index')).default
  await worker.scheduled({} as ScheduledController, env as never)
  expect((await web.call('/me')).status).toBe(401)
  expect(await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first()).toBeNull()
  expect((await new Device().signUp(email)).status).toBe(200)
})

describe('limits', () => {
  it('slows down password guessing', async () => {
    const email = someone()
    const { key } = await new Device().signUp(email)
    const ip = { 'CF-Connecting-IP': '203.0.113.9' }
    const guess = (k: string) => new Device().call('/auth/login', { email, key: k, device: { kind: 'web', label: 'x' } }, { headers: ip })
    for (let i = 0; i < 10; i++) expect((await guess(secret())).status).toBe(401)
    const blocked = await guess(key)
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0)
    // Wrong guesses from another address don't lock the owner out
    const owner = new Device().call('/auth/login', { email, key, device: { kind: 'web', label: 'x' } }, { headers: { 'CF-Connecting-IP': '198.51.100.7' } })
    expect((await owner).status).toBe(200)
  })

  it('counts a whole IPv6 network as one', async () => {
    expect(network('192.0.2.7')).toBe('192.0.2.7')
    expect(network('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2')
    expect(network('2001:db8:1::9')).toBe('2001:db8:1:0')
    expect(network('::1')).toBe('0:0:0:0')
    const email = someone()
    await new Device().signUp(email)
    const from = (ip: string) =>
      new Device().call('/auth/login', { email, key: secret(), device: { kind: 'web', label: 'x' } }, { headers: { 'CF-Connecting-IP': ip } })
    for (let i = 0; i < 10; i++) expect((await from(`2001:db8:7:7::${i}`)).status).toBe(401)
    expect((await from('2001:db8:7:7:aaaa::1')).status).toBe(429)
    expect((await from('2001:db8:7:8::1')).status).toBe(401)
  })

  it('turns away malformed input', async () => {
    const web = new Device()
    await web.signUp(someone())
    const bad = [
      { cursor: -1, changes: [], client: 'x' },
      { cursor: 0, changes: [{ id: 'x', type: 'reminder', v: { title: 'x'.repeat(301) }, t: { title: 1 } }], client: 'x' },
      { cursor: 0, changes: [{ id: 'x', type: 'reminder', v: { title: 'x' }, t: {} }], client: 'x' },
      { cursor: 0, changes: [{ id: '../x', type: 'reminder', v: {}, t: {} }], client: 'x' },
      { cursor: 0, changes: [{ id: 'x', type: 'reminder', v: { admin: true }, t: { admin: 1 } }], client: 'x' },
      { cursor: 0, changes: [{ id: 'x', type: 'reminder', v: { rule: { kind: 'daily', every: 0, from: '2027-02-31', times: [] } }, t: { rule: 1 } }], client: 'x' },
    ]
    for (const body of bad) expect((await web.call('/sync', body)).status, JSON.stringify(body)).toBe(400)
    const huge = await web.call('/sync', { cursor: 0, changes: [], client: 'x', junk: 'y'.repeat(1_100_000) })
    expect(huge.status).toBe(413)
    expect((await web.call('/nope')).status).toBe(404)
  })

  it('never lets an answer be cached', async () => {
    const res = await new Device().call('/config')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(new URL(HOST).protocol).toBe('https:')
  })
})
