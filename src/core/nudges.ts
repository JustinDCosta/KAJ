// Decides when to notify.
// Exact times ring on time. Windows start with silent notifications and ring on the last day.
// If nothing happens, the reminder comes back after the days in COMEBACKS.
import { addDays, clockMinutes, daysBetween, MINUTE, type Clock, type Day, type Zone } from './time'
import { expand, isCounted, reach, type Occurrence } from './rule'
import type { Alert, Log, Prefs, Reminder } from './model'
import { assess, progress, replacedAt, startsAt, type Status } from './status'

export type Why =
  /** Extra notice */
  | 'lead'
  /** Exact time */
  | 'time'
  /** Start of a window, or of a day without a set time */
  | 'open'
  /** During a window */
  | 'mid'
  /** Last day */
  | 'last'
  /** Overdue */
  | 'late'
  | 'snooze'

export interface Nudge {
  at: number
  rid: string
  key: string
  /** Answering one nudge cancels the others in its group */
  group: string
  level: Alert
  why: Why
  occ: Occurrence
}

/** Days after the due date */
const COMEBACKS = [1, 2, 3, 7, 14, 30]

const isQuiet = (c: Clock, p: Prefs): boolean => {
  if (p.quietFrom === p.quietTo) return false
  return p.quietFrom < p.quietTo ? c >= p.quietFrom && c < p.quietTo : c >= p.quietFrom || c < p.quietTo
}

/** Moves automatic times out of the quiet hours. Times set by the user stay. */
export const outsideQuiet = (c: Clock, p: Prefs): Clock => (isQuiet(c, p) ? p.quietTo : c)

/** Days of a window that get a notification, without the last one */
export function windowDays(length: number): number[] {
  if (length <= 1) return []
  if (length <= 3) return Array.from({ length: length - 1 }, (_, i) => i)
  const days = [0, Math.floor(length / 2), length - 2]
  if (length > 10) days.push(Math.floor((length * 3) / 4))
  return [...new Set(days)].sort((a, b) => a - b)
}

export function nudgesFor(
  r: Reminder,
  logs: readonly Log[],
  now: number,
  until: number,
  z: Zone,
  prefs: Prefs,
): Nudge[] {
  if (r.deleted || r.paused) return []
  const status = assess(r, logs, now, z)
  if (!status.occ) return []

  const out: Nudge[] = []
  const morning = outsideQuiet(prefs.morning, prefs)
  const evening = outsideQuiet(prefs.evening, prefs)
  const soft: Alert = r.alert === 'insist' ? 'ring' : 'silent'
  const comeback: Alert = r.alert === 'silent' ? 'silent' : 'ring'

  const following = upcoming(r, status.occ, until, z)
  const all = [status.occ, ...following]

  all.forEach((occ, i) => {
    // A later occurrence can already be done
    if (i > 0 && progress(occ, logs).closed) return
    const next = all[i + 1]
    const end = Math.min(until, next ? replacedAt(occ, next, z) : Infinity)
    const mine = i === 0 ? status : null
    const add = (at: number, level: Alert, why: Why, day?: Day) => {
      if (at <= now || at >= end) return
      const group = isCounted(r.rule) ? `${r.id}|${occ.key}|${day ?? z.local(at).day}` : `${r.id}|${occ.key}`
      out.push({ at, rid: r.id, key: occ.key, group, level, why, occ })
    }
    const comebacks = (from: Day) => {
      for (const n of COMEBACKS) add(z.instant(addDays(from, n), morning), n > 3 ? 'silent' : comeback, 'late')
    }

    if (mine && r.snooze?.key === occ.key) {
      // Snoozing replaces the rest of this occurrence's schedule
      add(r.snooze.until, r.alert, 'snooze')
      comebacks(z.local(r.snooze.until).day)
      return
    }

    if (occ.time) {
      const at = z.instant(occ.from, occ.time)
      if (r.rule.lead) add(at - r.rule.lead * MINUTE, soft, 'lead')
      add(at, r.alert, 'time')
      // Same evening if that's at least two hours later, then the next mornings
      if (clockMinutes(occ.time) + 120 <= clockMinutes(evening)) add(z.instant(occ.from, evening), comeback, 'late')
      comebacks(occ.from)
      return
    }

    const first = r.rule.times[0] ?? morning
    const lastly = first < evening ? evening : null

    if (isCounted(r.rule)) {
      for (const day of paceDays(occ, r.rule.from, mine, z.local(now).day)) {
        const level = day.must ? r.alert : soft
        add(z.instant(day.day, first), level, day.must ? 'last' : 'mid', day.day)
        if (day.must && lastly) add(z.instant(day.day, lastly), comeback, 'last', day.day)
      }
      return
    }

    const length = daysBetween(occ.from, occ.to) + 1
    if (r.rule.lead) add(z.instant(occ.from, first) - r.rule.lead * MINUTE, soft, 'lead')
    for (const n of windowDays(length)) add(z.instant(addDays(occ.from, n), first), soft, n === 0 ? 'open' : 'mid')
    add(z.instant(occ.to, first), r.alert, length === 1 ? 'open' : 'last')
    if (lastly) add(z.instant(occ.to, lastly), comeback, 'last')
    comebacks(occ.to)
  })

  return out.sort((a, b) => a.at - b.at)
}

/** Occurrences after the current one. `after` rules have none until they're done. */
function upcoming(r: Reminder, current: Occurrence, until: number, z: Zone): Occurrence[] {
  if (r.rule.kind === 'after' || r.rule.kind === 'someday') return []
  const start = startsAt(current, z)
  const horizon = addDays(z.local(until).day, reach(r.rule))
  return expand(r.rule, current.from, horizon).filter((o) => o.key !== current.key && startsAt(o, z) > start)
}

interface PaceDay {
  day: Day
  /** Skipping this day makes the goal impossible */
  must: boolean
}

/** Days to notify on for "3 days a week" */
function paceDays(occ: Occurrence, created: Day, status: Status | null, today: Day): PaceDay[] {
  const out: PaceDay[] = []
  const done = status?.done ?? 0
  const start = occ.from > created ? occ.from : created
  const length = daysBetween(start, occ.to) + 1
  for (let i = 0; i < length; i++) {
    const day = addDays(start, i)
    if (status && (day < today || (day === today && status.doneToday))) continue
    const expected = Math.floor(((i + 1) * occ.need) / length)
    const must = length - i <= occ.need - done
    if (must || (expected > done && expected > Math.floor((i * occ.need) / length))) out.push({ day, must })
  }
  return out
}

/** Nudges of all reminders, sorted by time */
export function plan(
  reminders: readonly Reminder[],
  logs: readonly Log[],
  now: number,
  until: number,
  z: Zone,
  prefs: Prefs,
): Nudge[] {
  const byReminder = new Map<string, Log[]>()
  for (const l of logs) {
    if (l.deleted) continue
    const list = byReminder.get(l.rid)
    if (list) list.push(l)
    else byReminder.set(l.rid, [l])
  }
  return reminders
    .flatMap((r) => nudgesFor(r, byReminder.get(r.id) ?? [], now, until, z, prefs))
    .sort((a, b) => a.at - b.at || (a.rid < b.rid ? -1 : 1))
}
