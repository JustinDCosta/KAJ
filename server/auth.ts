/**
 * Accounts.
 *
 * The client hashes the password with Argon2id. The server only stores an HMAC of the result, so a stolen
 * database can't be used without the PEPPER, and every guess still costs an Argon2id run.
 */
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { fromBase64Url, hmac, randomToken, sameText, toBase64Url } from './crypto'
import { gateAccount, gateAddress, gateUser } from './gate'
import { clearCookie, signedIn, startSession, type App } from './session'
import {
  beginBody,
  confirmBody,
  loginBody,
  passwordBody,
  recoverBody,
  recoveryBody,
  signupBody,
} from './schema'
import { read } from './read'
import type { Env } from './env'

/** Argon2id settings. Stored per account so they can be raised later. */
export const KDF = { a: 'argon2id', m: 19456, t: 2, p: 1 } as const

interface UserRow {
  id: string
  email: string
  salt: string
  kdf: string
  verifier: string
  recovery: string
}

const userByEmail = (env: Env, email: string) =>
  env.DB.prepare('SELECT * FROM users WHERE email = ? AND doomed = 0').bind(email).first<UserRow>()
export const userById = (env: Env, id: string) => env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>()

const verifierOf = (env: Env, id: string, key: string) => hmac(env.PEPPER, 'password', id, key)
const recoveryOf = (env: Env, id: string, key: string) => hmac(env.PEPPER, 'recovery', id, key)

export const auth = new Hono<App>()

/** Unknown addresses get a fake salt, so this doesn't reveal who has an account */
auth.post('/begin', async (c) => {
  const { email } = await read(c, beginBody)
  await gateAddress(c, 'begin', 60, 15)
  const user = await userByEmail(c.env, email)
  const decoy = toBase64Url(fromBase64Url(await hmac(c.env.PEPPER, 'salt', email)).slice(0, 16))
  return c.json({ salt: user?.salt ?? decoy, kdf: user ? (JSON.parse(user.kdf) as typeof KDF) : KDF })
})

auth.post('/signup', async (c) => {
  const body = await read(c, signupBody)
  await gateAddress(c, 'signup', 10, 60)
  const id = randomToken(15)
  const added = await c.env.DB.prepare(
    `INSERT INTO users (id, email, salt, kdf, verifier, recovery, created) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (email) DO NOTHING RETURNING id`,
  )
    .bind(
      id,
      body.email,
      body.salt,
      JSON.stringify(KDF),
      await verifierOf(c.env, id, body.key),
      await recoveryOf(c.env, id, body.recovery),
      Date.now(),
    )
    .first()
  if (!added) return c.json({ error: 'email-taken' }, 409)
  return c.json({ email: body.email, ...(await startSession(c, id, body.device)) })
})

auth.post('/login', async (c) => {
  const body = await read(c, loginBody)
  await gateAccount(c, 'login', body.email)
  const user = await userByEmail(c.env, body.email)
  // Same work in both cases, so the response time doesn't reveal anything
  const given = await verifierOf(c.env, user?.id ?? 'nobody', body.key)
  if (!user || !sameText(given, user.verifier)) return c.json({ error: 'no-match' }, 401)
  return c.json({ email: user.email, ...(await startSession(c, user.id, body.device)) })
})

auth.post('/recover', async (c) => {
  const body = await read(c, recoverBody)
  await gateAccount(c, 'recover', body.email)
  const user = await userByEmail(c.env, body.email)
  const given = await recoveryOf(c.env, user?.id ?? 'nobody', body.recovery)
  if (!user || !sameText(given, user.recovery)) return c.json({ error: 'no-match' }, 401)
  const old = await sessionIds(c.env, user.id)
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET salt = ?, kdf = ?, verifier = ?, recovery = ? WHERE id = ?').bind(
      body.salt,
      JSON.stringify(KDF),
      await verifierOf(c.env, user.id, body.key),
      await recoveryOf(c.env, user.id, body.nextRecovery),
      user.id,
    ),
    // Log out all devices
    c.env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(user.id),
    c.env.DB.prepare('DELETE FROM restore_keys WHERE user = ?').bind(user.id),
  ])
  await c.env.SPACE.getByName(user.id).signOut(old)
  return c.json({ email: user.email, ...(await startSession(c, user.id, body.device)) })
})

auth.post('/logout', signedIn, async (c) => {
  const { user, session } = c.get('who')
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(session),
    c.env.DB.prepare('DELETE FROM restore_keys WHERE session = ?').bind(session),
  ])
  await c.env.SPACE.getByName(user).signOut([session])
  clearCookie(c)
  return c.json({ ok: true })
})

auth.post('/password', signedIn, async (c) => {
  const body = await read(c, passwordBody)
  const { user: id, session } = c.get('who')
  await confirm(c, body.key)
  const others = (await sessionIds(c.env, id)).filter((s) => s !== session)
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET salt = ?, kdf = ?, verifier = ? WHERE id = ?').bind(
      body.salt,
      JSON.stringify(KDF),
      await verifierOf(c.env, id, body.next),
      id,
    ),
    c.env.DB.prepare('DELETE FROM sessions WHERE user = ? AND id <> ?').bind(id, session),
    c.env.DB.prepare('DELETE FROM restore_keys WHERE user = ? AND session <> ?').bind(id, session),
  ])
  await c.env.SPACE.getByName(id).signOut(others)
  return c.json({ ok: true })
})

auth.post('/recovery', signedIn, async (c) => {
  const body = await read(c, recoveryBody)
  const { user } = c.get('who')
  await confirm(c, body.key)
  await c.env.DB.prepare('UPDATE users SET recovery = ? WHERE id = ?')
    .bind(await recoveryOf(c.env, user, body.recovery), user)
    .run()
  return c.json({ ok: true })
})

auth.post('/delete-account', signedIn, async (c) => {
  const { key } = await read(c, confirmBody)
  const { user } = c.get('who')
  await confirm(c, key)
  await removeUser(c.env, user)
  clearCookie(c)
  return c.json({ ok: true })
})

auth.get('/sessions', signedIn, async (c) => {
  const { user, session } = c.get('who')
  const { results } = await c.env.DB.prepare(
    'SELECT id, kind, label, created, seen FROM sessions WHERE user = ? AND expires > ? ORDER BY seen DESC',
  )
    .bind(user, Date.now())
    .all<{ id: string }>()
  return c.json({ sessions: results.map((s) => ({ ...s, current: s.id === session })) })
})

auth.post('/sessions/:id/end', signedIn, async (c) => {
  const { user } = c.get('who')
  const id = c.req.param('id')
  const gone = await c.env.DB.prepare('DELETE FROM sessions WHERE id = ? AND user = ? RETURNING id').bind(id, user).first()
  if (!gone) return c.json({ error: 'not-found' }, 404)
  await c.env.DB.prepare('DELETE FROM restore_keys WHERE session = ?').bind(id).run()
  await c.env.SPACE.getByName(user).signOut([id])
  return c.json({ ok: true })
})

/**
 * Deletes an account. It's locked first, so no other device can write to it any more.
 * If this stops halfway, the nightly run finishes it.
 */
export async function removeUser(env: Env, user: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET doomed = 1 WHERE id = ?').bind(user),
    env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(user),
  ])
  await env.SPACE.getByName(user).wipe()
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user).run()
}

async function sessionIds(env: Env, user: string): Promise<string[]> {
  const { results } = await env.DB.prepare('SELECT id FROM sessions WHERE user = ?').bind(user).all<{ id: string }>()
  return results.map((s) => s.id)
}

/** Sensitive changes need the password again */
async function confirm(c: Parameters<typeof gateUser>[0], key: string): Promise<void> {
  await gateUser(c, 'confirm', 10, 15)
  const user = await userById(c.env, c.get('who').user)
  if (!user || !sameText(await verifierOf(c.env, user.id, key), user.verifier))
    throw new HTTPException(403, { res: Response.json({ error: 'no-match' }, { status: 403 }) })
}
