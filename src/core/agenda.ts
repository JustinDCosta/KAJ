// Builds the notification plan for a device.
// The phone and the push server don't know about rules. They only get a list of times and texts.
import { DAY, MINUTE, type Clock, type Day, type Zone } from './time'
import { isCounted, type Unit } from './rule'
import type { Alert, Log, Prefs, Reminder } from './model'
import { outsideQuiet, plan, type Nudge, type Why } from './nudges'
import { arrange, progress, type Item } from './status'
import { nudgeBody, type Voice } from './describe'

// Number of rings for "keep ringing"
export const INSIST_TIMES = 6

export interface PlanEntry {
  at: number
  rid: string
  key: string
  group: string
  level: Alert
  why: Why
  title: string
  body: string
  /** Minutes between repeats, only set for "keep ringing" */
  again?: number
  /** Set for "after" rules, so the phone can plan the next one while it's offline */
  after?: { every: number; unit: Unit }
}

export interface WidgetItem {
  rid: string
  key: string
  title: string
  /** Exact time, if there is one */
  clock: string
  needBy: Day | null
  /** Can be done on any day up to needBy */
  by: boolean
  due: number
  /** e.g. "1 of 3" */
  count: string
  after?: PlanEntry['after']
}

export interface DevicePlan {
  made: number
  /** End of the planned period */
  until: number
  entries: PlanEntry[]
  widget: WidgetItem[]
  /** Groups that can still have a notification, all others get removed */
  open: string[]
  /** Time for "tomorrow" if a reminder has none */
  morning: Clock
  /** Number of rings for "keep ringing" */
  rings: number
  h12: boolean
  /** Time zone the plan was made for. Clock times are moved if the phone is in another one. */
  zone: string
}

interface Input {
  reminders: readonly Reminder[]
  logs: readonly Log[]
  prefs: Prefs
  now: number
  zone: Zone
  h12: boolean
}

export function entryOf(n: Nudge, r: Reminder, logs: readonly Log[], input: Input): PlanEntry {
  const voice: Voice = { today: input.zone.local(n.at).day, h12: input.h12 }
  // Only needed for "1 of 3"
  const done = isCounted(r.rule) ? progress(n.occ, logs.filter((l) => l.rid === r.id)).done : 0
  return {
    at: n.at,
    rid: n.rid,
    key: n.key,
    group: n.group,
    level: n.level,
    why: n.why,
    title: r.title,
    body: nudgeBody(n, r, done, voice, input.zone),
    ...(n.level === 'insist' ? { again: input.prefs.insistEvery } : {}),
    ...(r.rule.kind === 'after' ? { after: { every: r.rule.every, unit: r.rule.unit } } : {}),
  }
}

export function devicePlan(input: Input, days = 60, max = 400): DevicePlan {
  const { reminders, logs, prefs, now, zone } = input
  const byId = new Map(reminders.map((r) => [r.id, r]))
  // Only look further ahead if there are few entries
  let end = now + 6 * DAY
  let nudges = plan(reminders, logs, now, end, zone, prefs)
  if (nudges.length < max && days > 6) {
    end = now + days * DAY
    nudges = plan(reminders, logs, now, end, zone, prefs)
  }
  const kept = nudges.slice(0, max)
  return {
    made: now,
    until: nudges.length > max ? kept.at(-1)!.at : end,
    entries: kept.map((n) => entryOf(n, byId.get(n.rid)!, logs, input)),
    widget: widgetItems(input),
    open: openGroups(input),
    morning: outsideQuiet(prefs.morning, prefs),
    rings: INSIST_TIMES,
    h12: input.h12,
    zone: zone.name,
  }
}

/** Groups that are open now */
export function openGroups({ reminders, logs, now, zone }: Pick<Input, 'reminders' | 'logs' | 'now' | 'zone'>): string[] {
  const { day } = zone.local(now)
  return Object.values(arrange(reminders, logs, now, zone))
    .flat()
    .flatMap(({ reminder: r, status: s }) => {
      if (r.paused || !s.occ || s.snoozed !== null || s.doneToday) return []
      return isCounted(r.rule) ? `${r.id}|${s.occ.key}|${day}` : `${r.id}|${s.occ.key}`
    })
}

export function widgetItems({ reminders, logs, now, zone }: Input, max = 20): WidgetItem[] {
  const bands = arrange(reminders, logs, now, zone)
  const near: Item[] = [...bands.now, ...bands.today, ...bands.week]
  return near.slice(0, max).map(({ reminder, status }) => {
    const occ = status.occ!
    return {
      rid: reminder.id,
      key: occ.key,
      title: reminder.title,
      clock: status.snoozed !== null ? zone.local(status.snoozed).clock : (occ.time ?? ''),
      needBy: status.needBy,
      by: status.snoozed === null && occ.from !== occ.to,
      due: status.due,
      count: isCounted(reminder.rule) ? `${status.done} of ${occ.need}` : '',
      ...(reminder.rule.kind === 'after' ? { after: { every: reminder.rule.every, unit: reminder.rule.unit } } : {}),
    }
  })
}

/** All rings after `from` and up to `to`, sorted by time. "Keep ringing" adds several per nudge. */
export function moments({ reminders, logs, zone, prefs }: Input, from: number, to: number): { at: number; nudge: Nudge }[] {
  const gap = prefs.insistEvery * MINUTE
  // Nudges from before `from` can still be repeating
  return plan(reminders, logs, from - INSIST_TIMES * gap, to, zone, prefs)
    .flatMap((nudge) => Array.from({ length: nudge.level === 'insist' ? INSIST_TIMES : 1 }, (_, i) => ({ at: nudge.at + i * gap, nudge })))
    .filter(({ at }) => at > from && at <= to)
    .sort((a, b) => a.at - b.at)
}
