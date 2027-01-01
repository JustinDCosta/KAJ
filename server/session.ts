/**
 * Sessions are random tokens. The database only has their hashes.
 * Browsers keep the token in an HttpOnly cookie, the Android app in encrypted storage.
 */
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { hmac, randomToken, sameText, sha256 } from './crypto'
import type { Env } from './env'

export interface Who {
  user: string
  session: string
  kind: 'web' | 'android'
}
export type App = { Bindings: Env; Variables: { who: Who } }
type C = Context<App>

const COOKIE = 'kaj'
const DAY = 86_400_000
const LIFE = { web: 90 * DAY, android: 400 * DAY }
const cookieOptions = { path: '/', httpOnly: true, secure: true, sameSite: 'Strict', prefix: 'host' } as const

export async function startSession(c: C, user: string, device: { kind: 'web' | 'android'; label: string }) {
  const token = randomToken()
  const id = randomToken(12)
  const now = Date.now()
  await c.env.DB.prepare(
    'INSERT INTO sessions (id, token, user, kind, label, created, seen, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, await sha256(token), user, device.kind, device.label, now, now, now + LIFE[device.kind])
    .run()
  if (device.kind === 'web') {
    setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: LIFE.web / 1000 })
    return { session: id }
  }
  return { session: id, token }
}

export const clearCookie = (c: C) => deleteCookie(c, COOKIE, cookieOptions)

/** Requires a valid session */
export const signedIn = createMiddleware<App>(async (c, next) => {
  const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(c.req.header('Authorization') ?? '')?.[1]
  const token = bearer ?? getCookie(c, COOKIE, 'host')
  if (!token) return c.json({ error: 'signed-out' }, 401)

  const row = await c.env.DB.prepare('SELECT id, user, kind, seen, expires FROM sessions WHERE token = ?')
    .bind(await sha256(token))
    .first<{ id: string; user: string; kind: 'web' | 'android'; seen: number; expires: number }>()
  const now = Date.now()
  // Cookies are only valid on the website, bearer tokens only in the app
  if (!row || row.expires < now || (row.kind === 'web') !== !bearer) {
    if (!bearer) clearCookie(c)
    return c.json({ error: 'signed-out' }, 401)
  }
  if (now - row.seen > DAY) {
    await c.env.DB.prepare('UPDATE sessions SET seen = ?, expires = ? WHERE id = ?')
      .bind(now, now + LIFE[row.kind], row.id)
      .run()
    if (!bearer) setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: LIFE.web / 1000 })
  }
  c.set('who', { user: row.user, session: row.id, kind: row.kind })
  await next()
})

/** CSRF protection in addition to SameSite=Strict: changes must come from our own origin */
export const sameOrigin = createMiddleware<App>(async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !c.req.header('Authorization')) {
    const origin = c.req.header('Origin')
    const host = c.req.header('Host') ?? new URL(c.req.url).host
    // Sandboxed frames send "null"
    if (origin && !isApp(origin) && (!URL.canParse(origin) || new URL(origin).host !== host))
      return c.json({ error: 'wrong-origin' }, 403)
  }
  await next()
})

/** Origin of the pages inside the Android app */
export const isApp = (origin: string) => origin === 'https://localhost'

// WebSockets can't send headers, so the app uses a signed ticket that is only valid for a short time
const TICKET_LIFE = 30_000

export async function makeTicket(env: Env, who: Who): Promise<string> {
  const body = `${who.user}.${who.session}.${Date.now() + TICKET_LIFE}`
  return `${body}.${await hmac(env.PEPPER, 'ticket', body)}`
}

export async function readTicket(env: Env, ticket: string): Promise<{ user: string; session: string } | null> {
  const [user, session, expires, mac] = ticket.split('.')
  if (!user || !session || !expires || !mac || +expires < Date.now()) return null
  return sameText(mac, await hmac(env.PEPPER, 'ticket', `${user}.${session}.${expires}`)) ? { user, session } : null
}
