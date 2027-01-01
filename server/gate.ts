// Rate limits: each key has `max` attempts per window
import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { hmac } from './crypto'
import type { App } from './session'

const MINUTE = 60_000

async function hit(c: Context<App>, name: string, subject: string, max: number, minutes: number): Promise<void> {
  const now = Date.now()
  const key = `${name}:${(await hmac(c.env.PEPPER, 'gate', name, subject)).slice(0, 22)}`
  const row = await c.env.DB.prepare(
    `INSERT INTO hits (key, n, reset) VALUES (?1, 1, ?2)
     ON CONFLICT (key) DO UPDATE SET
       n = CASE WHEN reset < ?3 THEN 1 ELSE n + 1 END,
       reset = CASE WHEN reset < ?3 THEN ?2 ELSE reset END
     RETURNING n, reset`,
  )
    .bind(key, now + minutes * MINUTE, now)
    .first<{ n: number; reset: number }>()
  if (row && row.n > max) {
    const wait = Math.max(1, Math.ceil((row.reset - now) / 1000))
    throw new HTTPException(429, {
      res: Response.json({ error: 'slow-down', wait }, { status: 429, headers: { 'Retry-After': String(wait) } }),
    })
  }
}

/** For IPv6 the whole /64 block counts, because one household usually has all of it */
export function network(ip: string): string {
  if (!ip.includes(':')) return ip
  const [head = '', tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  return [...left, ...Array<string>(gap).fill('0'), ...right].slice(0, 4).join(':')
}
const address = (c: Context<App>) => network(c.req.header('CF-Connecting-IP') ?? 'local')

/** Limits logins per account and address, per account, and per address */
export async function gateAccount(c: Context<App>, name: string, email: string): Promise<void> {
  await hit(c, `${name}-pair`, `${address(c)}|${email}`, 10, 15)
  await hit(c, `${name}-account`, email, 60, 60)
  await hit(c, `${name}-address`, address(c), 40, 15)
}

export const gateAddress = (c: Context<App>, name: string, max: number, minutes: number) =>
  hit(c, name, address(c), max, minutes)

export const gateUser = (c: Context<App>, name: string, max: number, minutes: number) =>
  hit(c, name, c.get('who').user, max, minutes)
