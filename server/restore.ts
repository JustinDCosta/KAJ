/**
 * Login on a new Android phone with Restore Credentials.
 *
 * Android moves a key pair to the new phone. The app signs a challenge with it and gets a new session.
 * Google Play expects this from apps with a login from April 2027.
 *
 * The WebAuthn library is large, so it's only loaded when needed.
 */
import { Hono } from 'hono'
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server'
import { fromBase64Url, randomToken, toBase64Url, utf8 } from './crypto'
import { gateAddress } from './gate'
import { read } from './read'
import { registerBody, restoreBody } from './schema'
import { signedIn, startSession, type App } from './session'
import { userById } from './auth'
import type { Env } from './env'

const LIFE = 5 * 60_000

const origins = (env: Env) =>
  env.ANDROID_KEYS.split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => `android:apk-key-hash:${k}`)

async function newChallenge(env: Env, user: string | null): Promise<string> {
  const id = randomToken()
  await env.DB.prepare('INSERT INTO challenges (id, user, expires) VALUES (?, ?, ?)')
    .bind(id, user, Date.now() + LIFE)
    .run()
  return id
}

/** Each challenge works once */
async function spendChallenge(env: Env, id: string): Promise<{ user: string | null } | null> {
  return env.DB.prepare('DELETE FROM challenges WHERE id = ? AND expires > ? RETURNING user')
    .bind(id, Date.now())
    .first<{ user: string | null }>()
}

export const restore = new Hono<App>()

restore.post('/options', signedIn, async (c) => {
  const who = c.get('who')
  const user = await userById(c.env, who.user)
  if (!user) return c.json({ error: 'signed-out' }, 401)
  const challenge = await newChallenge(c.env, who.user)
  return c.json({
    id: challenge,
    options: {
      challenge,
      rp: { name: 'KAJ', id: c.env.RP_ID },
      user: { id: toBase64Url(utf8(who.user)), name: user.email, displayName: user.email },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'discouraged' },
    },
  })
})

restore.post('/register', signedIn, async (c) => {
  const body = await read(c, registerBody)
  const who = c.get('who')
  const challenge = await spendChallenge(c.env, body.id)
  if (challenge?.user !== who.user) return c.json({ error: 'expired' }, 400)
  const { verifyRegistrationResponse } = await import('@simplewebauthn/server')
  const result = await verifyRegistrationResponse({
    response: body.response as unknown as RegistrationResponseJSON,
    expectedChallenge: body.id,
    expectedOrigin: origins(c.env),
    expectedRPID: c.env.RP_ID,
    requireUserVerification: false,
  }).catch(() => null)
  if (!result?.verified || !result.registrationInfo) return c.json({ error: 'not-verified' }, 400)
  const { id, publicKey } = result.registrationInfo.credential
  await c.env.DB.batch([
    // One key per session, so logging out also ends the key
    c.env.DB.prepare('DELETE FROM restore_keys WHERE session = ?').bind(who.session),
    c.env.DB.prepare('INSERT INTO restore_keys (id, user, session, key, created) VALUES (?, ?, ?, ?, ?)').bind(
      id,
      who.user,
      who.session,
      toBase64Url(publicKey),
      Date.now(),
    ),
  ])
  return c.json({ ok: true })
})

restore.post('/challenge', async (c) => {
  await gateAddress(c, 'restore', 20, 15)
  const challenge = await newChallenge(c.env, null)
  return c.json({
    id: challenge,
    options: { challenge, rpId: c.env.RP_ID, allowCredentials: [], userVerification: 'discouraged' },
  })
})

restore.post('/login', async (c) => {
  await gateAddress(c, 'restore', 20, 15)
  const body = await read(c, restoreBody)
  const challenge = await spendChallenge(c.env, body.id)
  if (!challenge || challenge.user !== null) return c.json({ error: 'expired' }, 400)
  const response = body.response as unknown as AuthenticationResponseJSON
  const row =
    typeof response.id === 'string'
      ? await c.env.DB.prepare('SELECT user, session, key FROM restore_keys WHERE id = ?')
          .bind(response.id)
          .first<{ user: string; session: string; key: string }>()
      : null
  if (!row) return c.json({ error: 'no-match' }, 401)
  const { verifyAuthenticationResponse } = await import('@simplewebauthn/server')
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: body.id,
    expectedOrigin: origins(c.env),
    expectedRPID: c.env.RP_ID,
    credential: { id: response.id, publicKey: fromBase64Url(row.key), counter: 0 },
    requireUserVerification: false,
  }).catch(() => null)
  const user = result?.verified ? await userById(c.env, row.user) : null
  if (!user) return c.json({ error: 'no-match' }, 401)
  return c.json({ email: user.email, ...(await startSession(c, user.id, body.device)) })
})

restore.post('/clear', signedIn, async (c) => {
  await c.env.DB.prepare('DELETE FROM restore_keys WHERE session = ?').bind(c.get('who').session).run()
  return c.json({ ok: true })
})
