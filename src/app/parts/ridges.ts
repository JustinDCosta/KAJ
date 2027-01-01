// Outline of the hills. The more is due on a day, the higher it gets.
import { addDays, clockMinutes, daysBetween, monthIndex, type Day, type Zone } from '../../core/time'
import { expand, isCounted, type Occurrence } from '../../core/rule'
import { currentOccurrence, progress } from '../../core/status'
import type { Log, Reminder } from '../../core/model'

export interface Ridges {
  today: number[]
  week: number[]
  month: number[]
  later: number[]
}

/** Some shape for days without reminders */
const GRAIN = [0.3, 0.75, 0.45, 0.9, 0.35, 0.6, 1, 0.5, 0.25, 0.7, 0.4, 0.8]
const HOURS = 8
const MONTHS = 11

const shape = (loads: number[], grain: number): number[] => {
  const top = Math.max(1.5, ...loads)
  return loads.map((v, i) => 0.14 + 0.7 * (v / top) + GRAIN[(i + grain) % GRAIN.length]! * (v ? 0.1 : 0.2))
}

export function ridges(reminders: readonly Reminder[], logs: readonly Log[], now: number, z: Zone): Ridges {
  const { day: today, clock } = z.local(now)
  const hours = Array<number>(HOURS).fill(0)
  const week = Array<number>(6).fill(0)
  const month = Array<number>(12).fill(0)
  const later = Array<number>(MONTHS).fill(0)
  const byReminder = Map.groupBy(logs, (l) => l.rid)
  const start = clockMinutes(clock)
  const slot = (1440 - start) / HOURS

  /** `n` days from today */
  const put = (day: Day, amount: number) => {
    const n = daysBetween(today, day)
    if (n < 1) return
    if (n < 7) week[n - 1]! += amount
    else if (n <= 30) month[Math.floor((n - 7) / 2)]! += amount
    else {
      const m = monthIndex(day) - monthIndex(today) - 1
      if (m < MONTHS) later[Math.max(0, m)]! += amount
    }
  }

  const add = (o: Occurrence) => {
    const from = o.from > today ? o.from : today
    const length = daysBetween(from, o.to) + 1
    if (length < 1) return
    const each = o.need / length
    for (let i = 0; i < Math.min(length, 60); i++) put(addDays(from, i), each)
    if (from !== today) return
    if (o.time) {
      const at = clockMinutes(o.time) - start
      if (at >= 0) hours[Math.min(HOURS - 1, Math.floor(at / slot))]! += 1
    } else if (o.to === today) for (let i = 0; i < HOURS; i++) hours[i]! += 1 / HOURS
  }

  for (const r of reminders) {
    if (r.paused) continue
    const own = byReminder.get(r.id) ?? []
    if (r.rule.kind === 'after' || r.rule.kind === 'once') {
      const o = currentOccurrence(r, own, now, z)
      if (o) add(o)
      continue
    }
    // Daily and weekly reminders would lift everything by the same amount
    const often = r.rule.kind === 'daily' || r.rule.kind === 'weekdays' || isCounted(r.rule)
    for (const o of expand(r.rule, today, addDays(today, often ? 30 : 365))) if (!progress(o, own).closed) add(o)
  }
  return { today: shape(hours, 0), week: shape(week, 3), month: shape(month, 5), later: shape(later, 1) }
}

/** Smooth line through the heights, closed at the bottom */
export function outline(heights: readonly number[], w = 400, h = 48): string {
  const n = heights.length
  const points = heights.map((y, i) => [((i + 0.5) * w) / n, h - y * h] as const)
  const all = [[0, h - heights[0]! * h * 0.92] as const, ...points, [w, h - heights[n - 1]! * h * 0.92] as const]
  let d = `M0 ${h + 2}L0 ${all[0]![1].toFixed(1)}`
  for (let i = 0; i + 1 < all.length; i++) {
    const [ax, ay] = all[i]!
    const [bx, by] = all[i + 1]!
    const mid = ((ax + bx) / 2).toFixed(1)
    d += `C${mid} ${ay.toFixed(1)} ${mid} ${by.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`
  }
  return `${d}L${w} ${h + 2}Z`
}
