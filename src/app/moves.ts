// Moving and postponing reminders
import { addDays, type Day, type Zone } from '../core/time'
import { repeats, type Rule } from '../core/rule'
import type { Prefs } from '../core/model'
import type { Band, Item } from '../core/status'
import { saySentence, sayClock, sayDay, type Voice } from '../core/describe'
import { outsideQuiet } from '../core/nudges'
import { reschedule, snooze } from './store'

export interface Context {
  now: number
  zone: Zone
  voice: Voice
  prefs: Prefs
}

export interface Move {
  /** e.g. "Tuesday at 15:00" */
  text: string
  /** Returns a function to undo it */
  run: () => () => void
}

/** "today at 18:30", "Tuesday at 09:00" */
export function sayInstant(ms: number, { zone, voice }: Context): string {
  const at = zone.local(ms)
  return `${sayDay(at.day, voice.today)} at ${sayClock(at.clock, voice.h12)}`
}

/**
 * Moves a reminder that was dropped on another band. One-off reminders get a new date. For repeating ones
 * only this occurrence moves, by a week at most.
 */
export function moveTo(item: Item, band: Band, day: Day | null, c: Context): Move | null {
  const { reminder: r, status } = item
  const { today } = c.voice
  const time = status.occ?.time ?? r.rule.times[0] ?? null
  if (r.paused) return null

  if (repeats(r.rule)) {
    const to = band === 'today' ? today : band === 'week' ? day : null
    if (!to || !status.occ) return null
    const evening = outsideQuiet(c.prefs.evening, c.prefs)
    const clocks = [time, to === today ? evening : outsideQuiet(c.prefs.morning, c.prefs)]
    const until =
      clocks.flatMap((t) => (t ? c.zone.instant(to, t) : [])).find((at) => at > c.now) ?? c.now + 3_600_000
    return { text: sayInstant(until, c), run: () => snooze(r.id, until) }
  }

  const rule = oneOff(r.rule, band, day, time, c)
  if (!rule) return null
  return { text: saySentence(rule, c.voice).slice(0, -1), run: () => reschedule(r.id, rule) }
}

function oneOff(old: Rule, band: Band, day: Day | null, time: string | null, c: Context): Rule | null {
  const { today } = c.voice
  const lead = old.lead ? { lead: old.lead } : {}
  const times = time ? [time] : []
  switch (band) {
    case 'today': {
      const ahead = times.filter((t) => c.zone.instant(today, t) > c.now)
      return { kind: 'once', from: today, to: today, times: ahead }
    }
    case 'week':
      return day ? { kind: 'once', from: day, to: day, times, ...lead } : null
    case 'month':
      return { kind: 'once', from: today, to: addDays(today, 29), times: [] }
    case 'later':
      return { kind: 'someday', times: [] }
    default:
      return null
  }
}
