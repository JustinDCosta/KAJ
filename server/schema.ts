import { z } from 'zod'
import { isClock, isDay, isZone } from '../src/core/time'

/** Schemas for all requests */
const day = z.string().refine(isDay, 'not a date')
const clock = z.string().refine(isClock, 'not a time')
const count = (max: number) => z.number().int().min(1).max(max)
const instant = z.number().int().min(0).max(8.64e15)
const id = z.string().regex(/^[A-Za-z0-9.~:-]{1,160}$/)
const key = z.string().regex(/^[A-Za-z0-9~:-]{1,80}$/)

const shared = {
  times: z.array(clock).max(24),
  until: day.optional(),
  lead: count(60 * 24 * 60).optional(),
}
const every = count(999)
const rule = z.discriminatedUnion('kind', [
  z.strictObject({ ...shared, kind: z.literal('someday') }),
  z.strictObject({ ...shared, kind: z.literal('once'), from: day, to: day }),
  z.strictObject({ ...shared, kind: z.literal('daily'), every, from: day }),
  z.strictObject({ ...shared, kind: z.literal('weekdays'), every, from: day, days: z.array(count(7)).min(1).max(7) }),
  z.strictObject({ ...shared, kind: z.literal('perweek'), every, from: day, count: count(7), start: count(7) }),
  z.strictObject({
    ...shared,
    kind: z.literal('dates'),
    every,
    from: day,
    dates: z.array(z.union([z.literal(-1), count(31)])).min(1).max(32),
  }),
  z.strictObject({
    ...shared,
    kind: z.literal('nth'),
    every,
    from: day,
    n: z.union([z.literal(-1), count(4)]),
    day: count(7),
  }),
  z.strictObject({
    ...shared,
    kind: z.literal('span'),
    every,
    from: day,
    first: count(31),
    last: z.union([z.literal(-1), count(31)]),
  }),
  z.strictObject({ ...shared, kind: z.literal('permonth'), every, from: day, count: count(31) }),
  z.strictObject({ ...shared, kind: z.literal('yearly'), every, from: day, month: count(12), date: count(31) }),
  z.strictObject({ ...shared, kind: z.literal('after'), every, unit: z.enum(['day', 'week', 'month', 'year']), from: day }),
])

const reminder = z.strictObject({
  title: z.string().max(300),
  note: z.string().max(4000),
  rule,
  alert: z.enum(['silent', 'ring', 'insist']),
  tags: z.array(z.string().min(1).max(40)).max(12),
  snooze: z.strictObject({ key, until: instant }).nullable(),
  paused: z.boolean(),
  created: instant,
  deleted: z.boolean(),
})
const log = z.strictObject({
  rid: id,
  key,
  day,
  at: instant,
  kind: z.enum(['done', 'skip']),
  deleted: z.boolean(),
})
const prefs = z.strictObject({
  morning: clock,
  evening: clock,
  weekStart: count(7),
  insistEvery: z.number().int().min(1).max(60),
  quietFrom: clock,
  quietTo: clock,
  clock: z.enum(['auto', '12', '24']),
  theme: z.enum(['auto', 'light', 'dark']),
})

const stamps = z.record(z.string().max(20), instant)
const rec = z
  .discriminatedUnion('type', [
    z.strictObject({ id, type: z.literal('reminder'), v: reminder.partial(), t: stamps }),
    z.strictObject({ id, type: z.literal('log'), v: log.partial(), t: stamps }),
    z.strictObject({ id: z.literal('prefs'), type: z.literal('prefs'), v: prefs.partial(), t: stamps }),
  ])
  .refine((r) => {
    const fields = Object.keys(r.v)
    return fields.length === Object.keys(r.t).length && fields.every((f) => f in r.t)
  }, 'every field needs the time it was written')

/** An unknown zone would lead to wrong times, so reject it */
const zoneName = z.string().max(64).refine(isZone, 'unknown time zone')
const act = z.strictObject({
  rid: id,
  key,
  day,
  at: instant,
  kind: z.enum(['done', 'skip', 'snooze', 'undo']),
  until: instant.optional(),
})

export const syncBody = z.strictObject({
  cursor: z.number().int().min(0),
  changes: z.array(rec).max(500),
  client: z.string().max(40),
})
export const openBody = z.strictObject({ group: z.string().max(300) })
export const actsBody = z.strictObject({ acts: z.array(act).max(200) })
export const deviceBody = z.strictObject({
  acts: z.array(act).max(200),
  tz: zoneName,
  h12: z.boolean(),
  cursor: z.number().int().min(0),
})
export const pushBody = z.strictObject({
  endpoint: z.url().max(1000),
  p256dh: z.string().max(200).nullable(),
  auth: z.string().max(100).nullable(),
  tz: zoneName,
  h12: z.boolean(),
})

const email = z
  .string()
  .max(254)
  .transform((s) => s.trim().toLowerCase())
  .pipe(z.email())
/** 32 bytes, base64url */
const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const salt = z.string().regex(/^[A-Za-z0-9_-]{22}$/)
const device = z.strictObject({ kind: z.enum(['web', 'android']), label: z.string().min(1).max(60) })

export const beginBody = z.strictObject({ email })
export const signupBody = z.strictObject({ email, salt, key: secret, recovery: secret, device })
export const loginBody = z.strictObject({ email, key: secret, device })
export const recoverBody = z.strictObject({ email, recovery: secret, salt, key: secret, nextRecovery: secret, device })
export const passwordBody = z.strictObject({ key: secret, salt, next: secret })
export const recoveryBody = z.strictObject({ key: secret, recovery: secret })
export const confirmBody = z.strictObject({ key: secret })
export const restoreBody = z.strictObject({ id: z.string().max(64), response: z.record(z.string(), z.unknown()), device })
export const registerBody = z.strictObject({ id: z.string().max(64), response: z.record(z.string(), z.unknown()) })

export type SyncBody = z.infer<typeof syncBody>
export type Act = z.infer<typeof act>
export type PushBody = z.infer<typeof pushBody>
