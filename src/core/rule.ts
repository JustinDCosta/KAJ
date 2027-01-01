// Repeat rules.
// An occurrence is a window of one or more days. Single days can also have an exact time.
import {
  addDays,
  addMonths,
  dayInMonth,
  daysBetween,
  maxDay,
  monthIndex,
  weekday,
  weekStartOf,
  yearOf,
  type Clock,
  type Day,
} from './time'

interface Shared {
  /** Exact times, empty means any time. In longer windows the first one is used for notifications. */
  times: Clock[]
  /** Last day on which a new occurrence can start */
  until?: Day
  /** Extra notice in minutes */
  lead?: number
}

export type Unit = 'day' | 'week' | 'month' | 'year'

export type Rule = Shared &
  (
    | { kind: 'someday' }
    /** A single day if from === to */
    | { kind: 'once'; from: Day; to: Day }
    | { kind: 'daily'; every: number; from: Day }
    /** 1 = Monday */
    | { kind: 'weekdays'; every: number; from: Day; days: number[] }
    /** Any `count` days of the week, which begins on `start` */
    | { kind: 'perweek'; every: number; from: Day; count: number; start: number }
    /** 1 to 31, -1 is the last day */
    | { kind: 'dates'; every: number; from: Day; dates: number[] }
    /** nth weekday of the month, -1 is the last one */
    | { kind: 'nth'; every: number; from: Day; n: number; day: number }
    /** Any day between two dates of the month */
    | { kind: 'span'; every: number; from: Day; first: number; last: number }
    /** Any `count` days of the month */
    | { kind: 'permonth'; every: number; from: Day; count: number }
    | { kind: 'yearly'; every: number; from: Day; month: number; date: number }
    /** Counted from the last time it was done */
    | { kind: 'after'; every: number; unit: Unit; from: Day }
  )

export type RuleKind = Rule['kind']

export interface Occurrence {
  /** Identifies the occurrence within its reminder */
  key: string
  from: Day
  to: Day
  /** Only for single days with an exact time */
  time: Clock | null
  /** How often it has to be done */
  need: number
}

export const repeats = (r: Rule): boolean => r.kind !== 'once' && r.kind !== 'someday'

/** Rules like "3 times a week" */
export const isCounted = (r: Rule): r is Extract<Rule, { kind: 'perweek' | 'permonth' }> =>
  r.kind === 'perweek' || r.kind === 'permonth'

const sortedUnique = (list: number[]) => [...new Set(list)].sort((a, b) => a - b)

/** One occurrence for each time of the day */
function onDay(day: Day, times: Clock[]): Occurrence[] {
  if (times.length === 0) return [{ key: day, from: day, to: day, time: null, need: 1 }]
  return [...new Set(times)].sort().map((time) => ({ key: `${day}T${time}`, from: day, to: day, time, need: 1 }))
}

const inWindow = (from: Day, to: Day, need = 1): Occurrence => ({
  key: `${from}~${to}`,
  from,
  to,
  time: null,
  need,
})

/** If the reminder was created in the middle of a period, only part of the count is needed */
function share(count: number, start: Day, end: Day, created: Day): number {
  const length = daysBetween(start, end) + 1
  const left = daysBetween(maxDay(start, created), end) + 1
  return Math.max(1, Math.min(left, Math.round((count * left) / length)))
}

/** First multiple of `step` from `origin` that is at least `target` */
const alignUp = (origin: number, target: number, step: number) =>
  target <= origin ? origin : origin + Math.ceil((target - origin) / step) * step

/**
 * Occurrences between the days `a` and `b`, in order.
 * `someday` has none and `after` depends on the history, see status.ts.
 */
export function expand(r: Rule, a: Day, b: Day): Occurrence[] {
  if (r.kind === 'someday' || r.kind === 'after') return []
  const out: Occurrence[] = []
  const last = r.until && r.until < b ? r.until : b
  const every = 'every' in r ? Math.max(1, r.every) : 1

  const addDay = (day: Day) => {
    if (day >= r.from && day >= a && day <= last) out.push(...onDay(day, r.times))
  }
  const addWindow = (from: Day, to: Day, need = 1) => {
    if (to >= r.from && to >= a && from <= last) out.push(inWindow(from, to, need))
  }

  switch (r.kind) {
    case 'once':
      if (r.from === r.to) addDay(r.from)
      else addWindow(r.from, r.to)
      break

    case 'daily': {
      const span = alignUp(0, daysBetween(r.from, a), every)
      for (let d = addDays(r.from, span); d <= last; d = addDays(d, every)) addDay(d)
      break
    }

    case 'weekdays': {
      const origin = weekStartOf(r.from)
      const days = sortedUnique(r.days)
      const first = alignUp(0, Math.floor(daysBetween(origin, a) / 7), every)
      for (let w = addDays(origin, first * 7); w <= last; w = addDays(w, every * 7))
        for (const d of days) addDay(addDays(w, d - 1))
      break
    }

    case 'perweek': {
      const origin = weekStartOf(r.from, r.start)
      const first = alignUp(0, Math.floor(daysBetween(origin, a) / 7), every)
      for (let w = addDays(origin, first * 7); w <= last; w = addDays(w, every * 7)) {
        const end = addDays(w, 6)
        addWindow(w, end, share(r.count, w, end, r.from))
      }
      break
    }

    case 'dates':
    case 'nth':
    case 'span':
    case 'permonth': {
      const origin = monthIndex(r.from)
      // The window can start in the month before
      const first = alignUp(origin, monthIndex(a) - 1, every)
      for (let m = first; dayInMonth(m, 1) <= last; m += every) {
        if (r.kind === 'dates') {
          const days = new Set(r.dates.map((date) => dayInMonth(m, date)))
          for (const day of [...days].sort()) addDay(day)
        } else if (r.kind === 'nth') {
          const day = nthWeekday(m, r.n, r.day)
          if (day) addDay(day)
        } else if (r.kind === 'span') {
          const wraps = r.last > 0 && (r.first < 0 || r.last < r.first)
          addWindow(dayInMonth(m, r.first), dayInMonth(wraps ? m + 1 : m, r.last))
        } else {
          const start = dayInMonth(m, 1)
          const end = dayInMonth(m, -1)
          addWindow(start, end, share(r.count, start, end, r.from))
        }
      }
      break
    }

    case 'yearly':
      for (let y = alignUp(yearOf(r.from), yearOf(a), every); y <= yearOf(last); y += every)
        addDay(dayInMonth(y * 12 + r.month - 1, r.date))
      break
  }
  return out
}

function nthWeekday(month: number, n: number, day: number): Day | null {
  if (n < 0) {
    const end = dayInMonth(month, -1)
    return addDays(end, -((weekday(end) - day + 7) % 7))
  }
  const start = dayInMonth(month, 1)
  const found = addDays(start, ((day - weekday(start) + 7) % 7) + (n - 1) * 7)
  return monthIndex(found) === month ? found : null
}

/** Longest possible gap between two occurrences in days */
export function reach(r: Rule): number {
  const every = 'every' in r ? Math.max(1, r.every) : 1
  switch (r.kind) {
    case 'daily':
      return every + 1
    case 'weekdays':
    case 'perweek':
      return every * 7 + 7
    case 'dates':
    case 'nth':
    case 'span':
    case 'permonth':
      // Not every month has a fifth Monday
      return every * 31 * 4 + 31
    case 'yearly':
      return every * 366 + 1
    default:
      return 0
  }
}

/** Next due day of an `after` rule */
export function dueAfter(r: Extract<Rule, { kind: 'after' }>, done: Day | null): Day {
  if (!done) return r.from
  switch (r.unit) {
    case 'day':
      return addDays(done, r.every)
    case 'week':
      return addDays(done, r.every * 7)
    case 'month':
      return addMonths(done, r.every)
    case 'year':
      return addMonths(done, r.every * 12)
  }
}

export const afterOccurrence = (day: Day, times: Clock[]): Occurrence => {
  const time = times[0] ?? null
  return { key: time ? `after:${day}T${time}` : `after:${day}`, from: day, to: day, time, need: 1 }
}
