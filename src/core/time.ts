/**
 * Dates and times.
 *
 * Rules use local dates and clock times, so "every Monday at 07:00" is at 07:00 in any time zone.
 * A Zone converts them to timestamps.
 */

/** Local date, YYYY-MM-DD */
export type Day = string
/** Local time, HH:MM */
export type Clock = string

export const MINUTE = 60_000
export const HOUR = 3_600_000
export const DAY = 86_400_000

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

// Planning converts the same days thousands of times
const numbers = new Map<Day, number>()
const names = new Map<number, Day>()
const CACHE = 20_000

/** Days since 1970-01-01 */
export function dayNum(d: Day): number {
  let n = numbers.get(d)
  if (n === undefined) {
    n = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DAY
    if (numbers.size > CACHE) numbers.clear()
    numbers.set(d, n)
  }
  return n
}

export function numDay(n: number): Day {
  let d = names.get(n)
  if (d === undefined) {
    d = new Date(n * DAY).toISOString().slice(0, 10)
    if (names.size > CACHE) names.clear()
    names.set(n, d)
  }
  return d
}

export const makeDay = (year: number, month: number, date: number): Day =>
  `${pad(year, 4)}-${pad(month)}-${pad(date)}`

export const yearOf = (d: Day) => +d.slice(0, 4)
export const monthOf = (d: Day) => +d.slice(5, 7)
export const dateOf = (d: Day) => +d.slice(8, 10)

export const addDays = (d: Day, n: number): Day => numDay(dayNum(d) + n)

/** Days from `a` to `b` */
export const daysBetween = (a: Day, b: Day): number => dayNum(b) - dayNum(a)

/** 1 = Monday, 7 = Sunday */
export const weekday = (d: Day): number => ((((dayNum(d) + 3) % 7) + 7) % 7) + 1

export const monthLength = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

/** Months since year 0 */
export const monthIndex = (d: Day): number => yearOf(d) * 12 + monthOf(d) - 1

/** Day in the month with this index. -1 and dates that are too high give the last day. */
export function dayInMonth(index: number, date: number): Day {
  const year = Math.floor(index / 12)
  const month = (index % 12) + 1
  const length = monthLength(year, month)
  return makeDay(year, month, date < 0 ? length : Math.min(date, length))
}

export const addMonths = (d: Day, n: number): Day => dayInMonth(monthIndex(d) + n, dateOf(d))

/** First day of the week of `d`, for weeks that begin on `start` (1 = Monday) */
export const weekStartOf = (d: Day, start = 1): Day => addDays(d, -((weekday(d) - start + 7) % 7))

export const maxDay = (a: Day, b: Day): Day => (a > b ? a : b)
export const minDay = (a: Day, b: Day): Day => (a < b ? a : b)

export const isDay = (s: unknown): s is Day =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && numDay(dayNum(s)) === s

export const isClock = (s: unknown): s is Clock =>
  typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

export const clockMinutes = (c: Clock): number => +c.slice(0, 2) * 60 + +c.slice(3, 5)

export function minutesClock(total: number): Clock {
  const m = ((total % 1440) + 1440) % 1440
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
}

export interface Local {
  day: Day
  clock: Clock
}

/** Converts between timestamps and local time in an IANA time zone */
export class Zone {
  readonly name: string
  private readonly format: Intl.DateTimeFormat
  /** Offset for each UTC day, null if it changes on that day */
  private readonly offsets = new Map<number, number | null>()

  constructor(name?: string) {
    this.format = new Intl.DateTimeFormat('en-US', {
      timeZone: name,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    this.name = this.format.resolvedOptions().timeZone
  }

  private measure(ms: number): number {
    const whole = Math.floor(ms / 1000) * 1000
    const p: Record<string, number> = {}
    for (const { type, value } of this.format.formatToParts(whole)) p[type] = +value
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - whole
  }

  /** Offset from UTC in ms */
  offset(ms: number): number {
    const day = Math.floor(ms / DAY)
    let known = this.offsets.get(day)
    if (known === undefined) {
      const start = this.measure(day * DAY)
      known = start === this.measure((day + 1) * DAY) ? start : null
      if (this.offsets.size > 2000) this.offsets.clear()
      this.offsets.set(day, known)
    }
    return known ?? this.measure(ms)
  }

  local(ms: number): Local {
    const wall = ms + this.offset(ms)
    const day = Math.floor(wall / DAY)
    return { day: numDay(day), clock: minutesClock(Math.floor((wall - day * DAY) / MINUTE)) }
  }

  /**
   * Timestamp of a local time. If clocks go forward and the time doesn't exist, it moves forward by the
   * same amount. If clocks go back and it exists twice, the first one is used.
   */
  instant(day: Day, clock: Clock): number {
    const wall = dayNum(day) * DAY + clockMinutes(clock) * MINUTE
    const before = this.offset(wall - DAY)
    const after = this.offset(wall + DAY)
    const first = wall - before
    if (before === after || this.offset(first) === before) return first
    const second = wall - after
    return this.offset(second) === after ? second : first
  }

  startOf(day: Day): number {
    return this.instant(day, '00:00')
  }
}

const zones = new Map<string, Zone>()

/** Cached zone by name, or the zone of this device. Unknown names fall back to UTC. */
export function zone(name?: string): Zone {
  if (name === undefined) return ownZone()
  let z = zones.get(name)
  if (!z) {
    z = new Zone(isZone(name) ? name : 'UTC')
    zones.set(name, z)
  }
  return z
}

export function isZone(name: string): boolean {
  try {
    return name !== '' && !!new Intl.DateTimeFormat('en', { timeZone: name })
  } catch {
    return false
  }
}

let own: Zone | undefined
let offset = 0
let asked = 0

/** The zone can change while the app is open. Reading its name is slow, so the offset is compared first. */
function ownZone(): Zone {
  const now = Date.now()
  const minutes = new Date(now).getTimezoneOffset()
  if (!own || minutes !== offset || Math.abs(now - asked) > 10_000) {
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions()
    if (own?.name !== timeZone) own = zone(timeZone)
    offset = minutes
    asked = now
  }
  return own
}
