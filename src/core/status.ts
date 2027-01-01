/**
 * Works out the current state of a reminder.
 *
 * An unfinished occurrence stays until it's done, skipped or replaced by the next one.
 * The band on the home screen depends on when it has to be done, not on when it started.
 */
import { addDays, daysBetween, type Day, type Zone } from './time'
import { afterOccurrence, dueAfter, expand, isCounted, reach, type Occurrence } from './rule'
import type { Log, Reminder } from './model'

export type Band = 'now' | 'today' | 'week' | 'month' | 'later'
export const BANDS: readonly Band[] = ['now', 'today', 'week', 'month', 'later']

export interface Status {
  band: Band
  /** Current or next occurrence. Null without a date or when everything is done. */
  occ: Occurrence | null
  done: number
  left: number
  /** The window has started */
  open: boolean
  /** The window or the exact time has passed */
  late: boolean
  /** There are no more occurrences */
  finished: boolean
  /** Has to be done by this day */
  needBy: Day | null
  /** Sort key */
  due: number
  /** Snoozed until, if that's in the future */
  snoozed: number | null
  /** For counted reminders: already done today */
  doneToday: boolean
}

const FAR = 3 * 366

export const live = (logs: readonly Log[]): Log[] => logs.filter((l) => !l.deleted)

/** Start of an occurrence */
export const startsAt = (o: Occurrence, z: Zone): number => (o.time ? z.instant(o.from, o.time) : z.startOf(o.from))

/** When `next` replaces an unfinished `o` */
export const replacedAt = (o: Occurrence, next: Occurrence, z: Zone): number =>
  next.from === o.from ? startsAt(next, z) : z.startOf(next.from)

/** Progress of an occurrence. Skipping it closes it. */
export function progress(o: Occurrence, logs: readonly Log[]): { done: number; closed: boolean } {
  let done = 0
  let skipped = false
  for (const l of logs) {
    if (l.deleted || l.key !== o.key) continue
    if (l.kind === 'skip') skipped = true
    else done++
  }
  return { done, closed: skipped || done >= o.need }
}

/** Last completion or skip, `after` rules count from there */
export function lastLog(logs: readonly Log[]): Log | null {
  let last: Log | null = null
  for (const l of logs) if (!l.deleted && (!last || l.at > last.at)) last = l
  return last
}

/** The occurrence that counts at `now` */
export function currentOccurrence(r: Reminder, logs: readonly Log[], now: number, z: Zone): Occurrence | null {
  const rule = r.rule
  if (rule.kind === 'someday') return null

  if (rule.kind === 'after') {
    const last = lastLog(logs)
    const day = dueAfter(rule, last ? last.day : null)
    return rule.until && day > rule.until ? null : afterOccurrence(day, rule.times)
  }

  const today = z.local(now).day

  if (rule.kind === 'once') {
    const all = expand(rule, rule.from, rule.to)
    const open = all.filter((o) => !progress(o, logs).closed)
    // With several times a day, the latest one that is due replaces the earlier ones
    const started = open.filter((o) => startsAt(o, z) <= now)
    const latest = all.filter((o) => startsAt(o, z) <= now).at(-1)
    if (latest && started.includes(latest)) return latest
    return open.find((o) => startsAt(o, z) > now) ?? null
  }

  const back = addDays(today, -reach(rule))
  // "Every Friday at 7", created on a Friday evening, starts next week
  const since = r.since ?? 0
  const ahead = expand(rule, back, addDays(today, reach(rule) + 1)).filter((o) => !o.time || startsAt(o, z) >= since)
  let index = -1
  for (let i = 0; i < ahead.length; i++) if (startsAt(ahead[i]!, z) <= now) index = i

  const begun = ahead[index]
  if (begun && !progress(begun, logs).closed) {
    const next = ahead[index + 1]
    if (!next || now < replacedAt(begun, next, z)) return begun
  }
  for (const o of ahead.slice(index + 1)) if (!progress(o, logs).closed) return o
  // Everything nearby is done, so look further ahead
  for (const o of expand(rule, addDays(today, 1), addDays(today, FAR)))
    if (startsAt(o, z) > now && !progress(o, logs).closed) return o
  return null
}

export function bandOf(daysAway: number): Band {
  if (daysAway <= 0) return 'today'
  if (daysAway < 7) return 'week'
  if (daysAway <= 30) return 'month'
  return 'later'
}

/** `logs` may only contain logs of `r` */
export function assess(r: Reminder, logs: readonly Log[], now: number, z: Zone): Status {
  const today = z.local(now).day
  const occ = currentOccurrence(r, logs, now, z)

  if (!occ) {
    const finished = r.rule.kind !== 'someday' || logs.some((l) => !l.deleted)
    return {
      band: 'later',
      occ: null,
      done: 0,
      left: 0,
      open: false,
      late: false,
      finished,
      needBy: null,
      due: Number.MAX_SAFE_INTEGER,
      snoozed: null,
      doneToday: false,
    }
  }

  const { done } = progress(occ, logs)
  const left = Math.max(0, occ.need - done)
  const open = startsAt(occ, z) <= now
  const counted = isCounted(r.rule)
  const doneToday = counted && logs.some((l) => !l.deleted && l.key === occ.key && l.day === today)

  let needBy = occ.to
  let due = occ.time ? z.instant(occ.to, occ.time) : z.startOf(addDays(occ.to, 1)) - 1
  let late = occ.time ? due <= now : occ.to < today

  if (counted && !late) {
    // There must be enough days left for the remaining ones
    const from = occ.from > today ? occ.from : doneToday ? addDays(today, 1) : today
    const days = daysBetween(from, occ.to) + 1
    needBy = addDays(from, Math.max(0, days - left))
    due = z.startOf(addDays(needBy, 1)) - 1
  }

  const snooze = r.snooze?.key === occ.key ? r.snooze.until : null
  const snoozed = snooze !== null && snooze > now ? snooze : null
  if (snooze !== null) {
    due = snooze
    needBy = z.local(snooze).day
    late = snooze <= now
  }

  const band: Band = late ? 'now' : bandOf(daysBetween(today, needBy))
  return { band, occ, done, left, open, late, finished: false, needBy, due, snoozed, doneToday }
}

export interface Item {
  reminder: Reminder
  logs: Log[]
  status: Status
}

/** All active reminders by band, sorted */
export function arrange(
  reminders: readonly Reminder[],
  logs: readonly Log[],
  now: number,
  z: Zone,
): Record<Band, Item[]> {
  const byReminder = new Map<string, Log[]>()
  for (const l of logs) {
    if (l.deleted) continue
    const list = byReminder.get(l.rid)
    if (list) list.push(l)
    else byReminder.set(l.rid, [l])
  }
  const out: Record<Band, Item[]> = { now: [], today: [], week: [], month: [], later: [] }
  for (const reminder of reminders) {
    if (reminder.deleted) continue
    const own = byReminder.get(reminder.id) ?? []
    const status = assess(reminder, own, now, z)
    if (status.finished) continue
    out[reminder.paused ? 'later' : status.band].push({ reminder, logs: own, status })
  }
  const byDue = (a: Item, b: Item) =>
    Number(a.reminder.paused) - Number(b.reminder.paused) ||
    a.status.due - b.status.due ||
    a.reminder.created - b.reminder.created
  for (const band of BANDS) out[band].sort(byDue)
  // Latest first
  out.now.reverse()
  return out
}
