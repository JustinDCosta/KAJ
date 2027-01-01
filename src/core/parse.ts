/**
 * Parses text like "gym 3x a week at 7am #health" into title, rule and tags.
 *
 * At each word it takes the longest phrase that matches. Everything else stays in the title.
 * Matches are returned as `marks` and can be switched off with `ignore`.
 */
import {
  addDays,
  addMonths,
  clockMinutes,
  dateOf,
  dayInMonth,
  isDay,
  makeDay,
  minutesClock,
  MINUTE,
  monthIndex,
  monthLength,
  monthOf,
  weekday,
  weekStartOf,
  yearOf,
  type Clock,
  type Day,
  type Zone,
} from './time'
import type { Rule, Unit } from './rule'
import type { Alert, Prefs } from './model'
import { thisMonth, thisWeek } from './describe'

export interface ParseContext {
  now: number
  zone: Zone
  prefs: Prefs
  /** 5/3 is 5 March */
  dayFirst: boolean
  /** Phrases that should stay in the title, lower case */
  ignore?: readonly string[]
}

export interface Mark {
  start: number
  end: number
}

export interface Parsed {
  title: string
  rule: Rule | null
  alert: Alert | null
  tags: string[]
  marks: Mark[]
}

interface Found {
  times?: Clock[]
  /** An hour without am or pm, like "at 7" */
  bareHour?: number
  /** Morning, evening etc., used if there's no exact time */
  part?: Clock
  date?: Day
  /** The date comes from a weekday, needed for "every 2 weeks on Friday" */
  dateIsWeekday?: boolean
  dateHasYear?: boolean
  window?: { from: Day; to: Day }
  weekdays?: number[]
  weekEvery?: number
  interval?: { n: number; unit: Unit | 'hour' }
  monthDates?: number[]
  nth?: { n: number; day: number }
  span?: [number, number]
  count?: { n: number; per: 'day' | 'week' | 'month'; every: number }
  after?: { n: number; unit: Unit }
  until?: Day
  start?: Day
  lead?: number
  instant?: number
  alert?: Alert
  tag?: string
}

const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  other: 2,
  second: 2,
  third: 3,
  'a couple of': 2,
  'couple of': 2,
}
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, last: -1, '1st': 1, '2nd': 2, '3rd': 3, '4th': 4 }

const N = '(\\d{1,3}|a couple of|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty)'
const num = (s: string): number => NUMBERS[s.toLowerCase()] ?? +s

const FULL = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday'
const SHORT = 'mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun'
const WD = `(?:${FULL}|${SHORT})`
const WDS = `(?:(?:${FULL})s?|${SHORT})`
const dayIndex = (s: string): number =>
  ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].indexOf(s.toLowerCase().slice(0, 2)) + 1

const MON =
  '(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)'
const monthNumber = (s: string): number =>
  ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
    s.toLowerCase().slice(0, 3),
  ) + 1

const TH = '(?:st|nd|rd|th)?'
const DASH = '\\s*(?:-|–|—|to|until|till|through|and)\\s*'
const AP = '(am|pm|a\\.m\\.|p\\.m\\.)'
const AND = '\\s*(?:,\\s*and\\s+|,|&|\\+|\\band\\b)\\s*'
const UNIT = '(days?|weeks?|months?|years?)'
const unitOf = (s: string): Unit => s.toLowerCase().replace(/s$/, '') as Unit

/** 7:30, 7.30pm, 7pm, 19:00 */
const TIMEISH = `(?:\\d{1,2}[:.]\\d{2}\\s*${AP}?|\\d{1,2}\\s*${AP}|noon|midday|midnight)`
/** A single hour, only allowed after "at" */
const BARE = '(?:\\d{1,2})'

function toClock(hour: number, minute: number, ap: string | undefined): Clock | null {
  if (minute > 59) return null
  let h = hour
  if (ap) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (ap.toLowerCase().startsWith('p') ? 12 : 0)
  }
  return h > 23 ? null : minutesClock(h * 60 + minute)
}

/** With `bare`, a single hour is allowed. 1 to 6 means afternoon. */
function readClock(text: string, bare: boolean): Clock | null {
  const s = text.trim().toLowerCase()
  if (s === 'noon' || s === 'midday') return '12:00'
  if (s === 'midnight') return '00:00'
  let m = /^(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(s)
  if (m) return toClock(+m[1]!, +m[2]!, m[3])
  m = /^(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)$/.exec(s)
  if (m) return toClock(+m[1]!, 0, m[2])
  m = bare ? /^(\d{1,2})$/.exec(s) : null
  if (!m) return null
  const h = +m[1]!
  return toClock(h >= 1 && h <= 6 ? h + 12 : h, 0, undefined)
}

interface Scan extends ParseContext {
  today: Day
  clock: Clock
}

type Handler = (m: RegExpExecArray, c: Scan, before: Found | null) => Found | null

/** Next date with this weekday. Today only counts with `allowToday`. */
function comingWeekday(c: Scan, day: number, allowToday = false): Day {
  const gap = (day - weekday(c.today) + 7) % 7
  return addDays(c.today, gap === 0 && !allowToday ? 7 : gap)
}

/** Without a year, take the next one */
function nextDate(c: Scan, month: number, date: number, year?: number): Day | null {
  if (month < 1 || date < 1) return null
  if (year !== undefined) return date <= monthLength(year, month) ? makeDay(year, month, date) : null
  for (let y = yearOf(c.today); y < yearOf(c.today) + 5; y++) {
    if (date <= monthLength(y, month)) {
      const day = makeDay(y, month, date)
      if (day >= c.today) return day
    }
  }
  return null
}

const nextMonthDate = (c: Scan, date: number): Day | null => {
  if (date < 1 || date > 31) return null
  const day = dayInMonth(monthIndex(c.today), date)
  return day >= c.today ? day : dayInMonth(monthIndex(c.today) + 1, date)
}

/** Dates after "by", "until", "from" etc. */
const DAY_EXPRESSION =
  `(?:today|tonight|tomorrow|tmrw|tmr|(?:the\\s+)?day after tomorrow` +
  `|(?:the\\s+)?end of (?:the\\s+|this\\s+|next\\s+)?(?:week|month|year)|(?:this|next)\\s+(?:week|weekend|month)|the weekend` +
  `|(?:this\\s+|next\\s+)?${WD}` +
  `|(?:the\\s+)?\\d{1,2}${TH}\\s+(?:of\\s+)?${MON}(?:,?\\s+\\d{4})?|${MON}\\s+\\d{1,2}${TH}(?:,?\\s+\\d{4})?` +
  `|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)|${MON})`

function readDay(text: string, c: Scan): { from: Day; to: Day } | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, ' ')
  const one = (d: Day | null) => (d ? { from: d, to: d } : null)
  let m: RegExpExecArray | null

  if (s === 'today' || s === 'tonight') return one(c.today)
  if (s === 'tomorrow' || s === 'tmr' || s === 'tmrw') return one(addDays(c.today, 1))
  if (s.endsWith('day after tomorrow')) return one(addDays(c.today, 2))

  const nextWeek = addDays(weekStartOf(c.today, c.prefs.weekStart), 7)
  const nextMonth = monthIndex(c.today) + 1
  if ((m = /end of (the |this |next )?(week|month|year)$/.exec(s))) {
    const next = m[1] === 'next '
    if (m[2] === 'week') return one(next ? addDays(nextWeek, 6) : addDays(nextWeek, -1))
    if (m[2] === 'month') return one(dayInMonth(next ? nextMonth : nextMonth - 1, -1))
    return one(makeDay(yearOf(c.today) + (next ? 1 : 0), 12, 31))
  }
  if (s === 'this week') return thisWeek(c.today, c.prefs.weekStart)
  if (s === 'next week') return { from: nextWeek, to: addDays(nextWeek, 6) }
  if (s === 'this weekend' || s === 'the weekend' || s === 'next weekend') {
    const wd = weekday(c.today)
    const saturday = wd === 7 ? addDays(c.today, -1) : addDays(c.today, 6 - wd)
    if (s === 'next weekend') return { from: addDays(saturday, 7), to: addDays(saturday, 8) }
    return { from: wd === 7 ? c.today : saturday, to: addDays(saturday, 1) }
  }
  if (s === 'this month') return thisMonth(c.today)
  if (s === 'next month') return { from: dayInMonth(nextMonth, 1), to: dayInMonth(nextMonth, -1) }

  if ((m = new RegExp(`^(this |next )?(${WD})$`).exec(s))) {
    const day = dayIndex(m[2]!)
    if (m[1] === 'next ') return one(addDays(weekStartOf(c.today), 6 + day))
    return one(comingWeekday(c, day))
  }
  if ((m = new RegExp(`^(?:the )?(\\d{1,2})${TH} (?:of )?${MON}(?:,? (\\d{4}))?$`).exec(s)))
    return one(nextDate(c, monthNumber(m[2]!), +m[1]!, m[3] ? +m[3] : undefined))
  if ((m = new RegExp(`^${MON} (\\d{1,2})${TH}(?:,? (\\d{4}))?$`).exec(s)))
    return one(nextDate(c, monthNumber(m[1]!), +m[2]!, m[3] ? +m[3] : undefined))
  if (/^\d{4}-/.test(s)) return isDay(s) ? one(s) : null
  if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s))) {
    const [a, b] = [+m[1]!, +m[2]!]
    const dayFirst = a > 12 || (b <= 12 && c.dayFirst)
    const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : undefined
    return one(dayFirst ? nextDate(c, b, a, year) : nextDate(c, a, b, year))
  }
  if ((m = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)$/.exec(s))) return one(nextMonthDate(c, +m[1]!))
  if ((m = new RegExp(`^${MON}$`).exec(s))) {
    const first = nextDate(c, monthNumber(m[1]!), monthLength(yearOf(c.today), monthNumber(m[1]!)))
    return first ? { from: makeDay(yearOf(first), monthOf(first), 1), to: dayInMonth(monthIndex(first), -1) } : null
  }
  return null
}

const PARTS = '(morning|afternoon|evening|night)'
function partClock(part: string, c: Scan): Clock {
  switch (part.toLowerCase()) {
    case 'morning':
      return c.prefs.morning
    case 'afternoon':
      return '15:00'
    case 'evening':
      return c.prefs.evening
    default:
      return '21:00'
  }
}

/** Spreads `count` times evenly between morning and evening */
function spread(count: number, c: Scan): Clock[] {
  const a = clockMinutes(c.prefs.morning)
  const b = Math.max(clockMinutes(c.prefs.evening), a + 60)
  if (count <= 1) return [c.prefs.morning]
  return Array.from({ length: count }, (_, i) => minutesClock(Math.round((a + ((b - a) * i) / (count - 1)) / 30) * 30))
}

function weekdayList(text: string): number[] {
  const words = text.toLowerCase().match(new RegExp(`${WD}|-|–|\\bto\\b|\\bthrough\\b`, 'g')) ?? []
  const out: number[] = []
  let range = false
  for (const w of words) {
    if (/^(-|–|to|through)$/.test(w)) {
      range = true
      continue
    }
    const day = dayIndex(w)
    const from = out.at(-1)
    if (range && from !== undefined) for (let d = (from % 7) + 1; d !== day; d = (d % 7) + 1) out.push(d)
    out.push(day)
    range = false
  }
  return [...new Set(out)].sort((x, y) => x - y)
}

const MONTHLY = '(?:\\s*,?\\s*(?:of\\s+)?(?:every|each|the|a)\\s+month|\\s*,?\\s*monthly)'
const LAST_DONE =
  "(?:\\s+(?:after|since)\\s+(?:(?:i(?:'ve)?|it(?:'s| is| was)?)\\s+)?(?:last\\s+)?(?:doing it|done it|do it|did it|done|finishing|finished|completion|completing it|completed|the last time|the last one|last time)|\\s+after last(?:\\s+done)?)"

const PATTERNS: [string, Handler][] = [
  // Tags and alerts
  ['#([\\p{L}\\d][\\p{L}\\d_-]*)', (m) => ({ tag: m[1]! })],
  ['(?:and\\s+)?(?:keep (?:ringing|nagging|reminding me)|nag me|until (?:i do it|done|it\'s done))', () => ({ alert: 'insist' })],
  ['(?:silently|quietly)$', () => ({ alert: 'silent' })],
  ['!+$', () => ({ alert: 'insist' })],

  // Extra notice
  [
    `(?:remind me\\s+|with\\s+|and\\s+)?${N}\\s*(minutes?|mins?|hours?|hrs?|days?|weeks?)\\s+(?:before(?:hand)?|early|earlier|in advance|ahead|notice|heads[- ]up)`,
    (m) => {
      const unit = m[2]!.toLowerCase()
      const size = unit.startsWith('m') ? 1 : unit.startsWith('h') ? 60 : unit.startsWith('d') ? 1440 : 10080
      return { lead: num(m[1]!) * size }
    },
  ],

  // Counted from the last time
  [`(?:every\\s+)?${N}\\s+${UNIT}${LAST_DONE}`, (m) => ({ after: { n: num(m[1]!), unit: unitOf(m[2]!) } })],

  // A number of times per period
  [
    `(once|twice|thrice|${N}\\s*(?:x|×|times|days?))\\s*(?:a|an|per|each|every|/)\\s*(day|week|month)`,
    (m) => counted(m[1]!, 1, m[3]!),
  ],
  [
    `(once|twice|thrice|${N}\\s*(?:x|×|times))\\s+every\\s+(?:${N}|other|second|third)\\s+(weeks?|months?)`,
    (m) => counted(m[1]!, num(m[3] ?? (/third/i.test(m[0]!) ? '3' : '2')), m[4]!.replace(/s$/i, '')),
  ],
  ['(once|twice) (daily|weekly|monthly)', (m) => counted(m[1]!, 1, { daily: 'day', weekly: 'week', monthly: 'month' }[m[2]!.toLowerCase()]!)],

  // Monthly patterns
  [
    `(?:on\\s+)?(?:the\\s+)?(?:every\\s+)?(first|second|third|fourth|last|1st|2nd|3rd|4th)\\s+(${WD})(?:\\s+(?:of|in)\\s+(?:the|every|each)\\s+month|\\s+(?:every|each) month|\\s+monthly)`,
    (m) => ({ nth: { n: ORDINALS[m[1]!.toLowerCase()]!, day: dayIndex(m[2]!) } }),
  ],
  [`every\\s+(first|third|fourth|last|1st|3rd|4th)\\s+(${WD})`, (m) => ({ nth: { n: ORDINALS[m[1]!.toLowerCase()]!, day: dayIndex(m[2]!) } })],
  ['(?:on\\s+)?(?:the\\s+)?last day (?:of|in) (?:the|every|each) month', () => ({ monthDates: [-1], interval: { n: 1, unit: 'month' } })],
  ['(?:at\\s+)?(?:the\\s+)?end of (?:every|each) month', () => ({ monthDates: [-1], interval: { n: 1, unit: 'month' } })],
  [
    `(?:any (?:day|time)\\s+)?(?:from\\s+|between\\s+)?(?:the\\s+)?(\\d{1,2})${TH}${DASH}(?:the\\s+)?(\\d{1,2})${TH}${MONTHLY}`,
    (m) => span(+m[1]!, +m[2]!),
  ],
  [
    `(?:every|each)\\s+month\\s+(?:on\\s+|from\\s+|between\\s+)?(?:the\\s+)?(\\d{1,2})${TH}\\s*(?:-|–|to|until|till)\\s*(?:the\\s+)?(\\d{1,2})${TH}`,
    (m) => span(+m[1]!, +m[2]!),
  ],
  [
    `(?:on\\s+)?(?:the\\s+)?((?:\\d{1,2}(?:st|nd|rd|th)${AND})*\\d{1,2}(?:st|nd|rd|th))${MONTHLY}`,
    (m) => monthDates(m[1]!, 1),
  ],
  [
    `(?:every|each)\\s+(?:${N}\\s+)?months?\\s+on\\s+(?:the\\s+)?((?:\\d{1,2}${TH}${AND})*\\d{1,2}${TH})`,
    (m) => monthDates(m[2]!, m[1] ? num(m[1]) : 1),
  ],
  [`monthly\\s+on\\s+(?:the\\s+)?((?:\\d{1,2}${TH}${AND})*\\d{1,2}${TH})`, (m) => monthDates(m[1]!, 1)],

  // Weekly patterns
  ['(?:on\\s+|every\\s+|each\\s+)?(?:weekdays?|week days|workdays?|working days?)', () => ({ weekdays: [1, 2, 3, 4, 5] })],
  ['(?:on\\s+weekends|weekends|(?:every|each)\\s+weekend)', () => ({ weekdays: [6, 7] })],
  [
    `(?:every|each)\\s+(?:(other|second|2nd|third|3rd)\\s+)?(${WDS}(?:(?:${AND}|\\s*(?:-|–|\\bto\\b|\\bthrough\\b)\\s*|\\s+)(?:every\\s+)?${WDS})*)`,
    (m) => ({
      weekdays: weekdayList(m[2]!),
      ...(m[1] ? { weekEvery: /third|3rd/i.test(m[1]) ? 3 : 2 } : {}),
    }),
  ],
  // Several weekdays or a plural mean every week
  [
    `(?:on\\s+)?(${WDS}(?:(?:${AND}|\\s*(?:-|–|\\bto\\b|\\bthrough\\b)\\s*|\\s+)${WDS})+|(?:${FULL})s)`,
    (m) => ({ weekdays: weekdayList(m[1]!) }),
  ],

  // Plain repeats
  [`(?:every|each)\\s+${PARTS}`, (m, c) => ({ interval: { n: 1, unit: 'day' }, part: partClock(m[1]!, c) })],
  ['(?:every ?day|each day|daily)', () => ({ interval: { n: 1, unit: 'day' } })],
  ['nightly', () => ({ interval: { n: 1, unit: 'day' }, part: '21:00' })],
  ['hourly', () => ({ interval: { n: 1, unit: 'hour' } })],
  ['(?:every week|each week|weekly)', () => ({ interval: { n: 1, unit: 'week' } })],
  ['(?:fortnightly|biweekly|every fortnight)', () => ({ interval: { n: 2, unit: 'week' } })],
  ['(?:every month|each month|monthly)', () => ({ interval: { n: 1, unit: 'month' } })],
  ['quarterly', () => ({ interval: { n: 3, unit: 'month' } })],
  ['(?:every year|each year|yearly|annually)', () => ({ interval: { n: 1, unit: 'year' } })],
  [`every\\s+(?:${N}|other|second)\\s+(hours?|${UNIT.slice(1, -1)})`, (m) => ({ interval: { n: num(m[1] ?? 'other'), unit: unitOf(m[2]!) } })],
  ['every half(?: an)? year', () => ({ interval: { n: 6, unit: 'month' } })],

  // Relative
  [`in\\s+${N}\\s*(minutes?|mins?|hours?|hrs?)`, (m, c) => ({ instant: c.now + num(m[1]!) * (/^m/i.test(m[2]!) ? 1 : 60) * MINUTE })],
  ['in half an hour', (_, c) => ({ instant: c.now + 30 * MINUTE })],
  [`(?:in\\s+${N}\\s+${UNIT}|${N}\\s+${UNIT}\\s+from now)`, (m, c) => ({ date: shift(c.today, num(m[1] ?? m[3]!), unitOf(m[2] ?? m[4]!)) })],
  [
    `(?:some ?time\\s+|any ?time\\s+|any day\\s+)?(?:with)?in\\s+(?:the\\s+next\\s+)?${N}\\s+${UNIT}`,
    (m, c) =>
      /within|the\s+next/i.test(m[0]!) ? { window: { from: c.today, to: shift(c.today, num(m[1]!), unitOf(m[2]!)) } } : null,
  ],

  // Date ranges
  [
    `(?:from\\s+|between\\s+)?(?:the\\s+)?(\\d{1,2})${TH}${DASH}(?:the\\s+)?(\\d{1,2})${TH}\\s+(?:of\\s+)?${MON}(?:,?\\s+(\\d{4}))?`,
    (m, c) => range(c, monthNumber(m[3]!), +m[1]!, +m[2]!, m[4]),
  ],
  [
    `(?:from\\s+|between\\s+)?${MON}\\s+(\\d{1,2})${TH}${DASH}(\\d{1,2})${TH}(?:,?\\s+(\\d{4}))?`,
    (m, c) => range(c, monthNumber(m[1]!), +m[2]!, +m[3]!, m[4]),
  ],
  [
    `(?:from|between)\\s+(${DAY_EXPRESSION})\\s*(?:-|–|to|until|till|and)\\s*(${DAY_EXPRESSION})`,
    (m, c) => {
      const parts = new RegExp(`^(?:from|between)\\s+(.+?)\\s*(?:-|–|\\bto\\b|\\buntil\\b|\\btill\\b|\\band\\b)\\s*(.+)$`, 'i').exec(m[0]!)
      const a = parts && readDay(parts[1]!, c)
      const b = parts && readDay(parts[2]!, c)
      return a && b && b.to > a.from ? { window: { from: a.from, to: b.to } } : null
    },
  ],

  // Deadlines and bounds
  [
    `(?:some ?time\\s+|any ?time\\s+|any day\\s+)?(by|before|until|till|til|from|starting(?:\\s+(?:on|from))?|start(?:ing)?)\\s+(?:on\\s+)?(${DAY_EXPRESSION})`,
    (m, c) => {
      const word = m[1]!.toLowerCase()
      const text = m[0]!.replace(/^.*?\b(?:by|before|until|till|til|from|starting(?:\s+(?:on|from))?|start(?:ing)?)\s+(?:on\s+)?/i, '')
      const day = readDay(text, c)
      if (!day) return null
      if (/^(until|till?)$/.test(word)) return { until: day.to }
      if (/^(from|start)/.test(word)) return { start: day.from }
      const to = word === 'before' ? addDays(day.from, -1) : day.to
      if (to < c.today) return null
      return to === c.today ? { date: to } : { window: { from: c.today, to } }
    },
  ],

  // Windows
  [
    '(?:some ?time\\s+|any ?time\\s+|any day\\s+|later\\s+|at\\s+)?((?:this|next)\\s+(?:week|month|weekend)|(?:on\\s+)?the weekend)',
    (m, c) => {
      const w = readDay(m[1]!.replace(/^on\s+/i, ''), c)
      return w && (w.from === w.to ? { date: w.from } : { window: w })
    },
  ],
  ['(?:some ?time\\s+)?this year', (_, c) => ({ window: { from: c.today, to: makeDay(yearOf(c.today), 12, 31) } })],
  [`(?:some ?time\\s+|any ?time\\s+)?in\\s+${MON}`, (m, c) => {
    const w = readDay(m[1]!, c)
    return w && { window: { from: w.from < c.today ? c.today : w.from, to: w.to } }
  }],

  // Single dates
  ['tonight', (_, c) => ({ date: c.today, part: '20:00' })],
  [`this\\s+${PARTS}`, (m, c) => ({ date: c.today, part: partClock(m[1]!, c) })],
  ['(?:today|tomorrow|tmrw|tmr|(?:the\\s+)?day after tomorrow)', (m, c) => ({ date: readDay(m[0]!, c)!.from })],
  [
    `(?:on\\s+)?(?:(this|next|coming)\\s+)?(${FULL})`,
    (m, c) => ({ date: readDay(`${/next/i.test(m[1] ?? '') ? 'next ' : ''}${m[2]}`, c)!.from, dateIsWeekday: true }),
  ],
  [
    `(?:on\\s+(?:(?:this|next|coming)\\s+)?|(?:this|next|coming)\\s+)(${SHORT})`,
    (m, c) => ({ date: readDay(`${/next/i.test(m[0]!) ? 'next ' : ''}${m[1]}`, c)!.from, dateIsWeekday: true }),
  ],
  // Short names like "sat" are also words, so they only count at the end or before a time
  [`(${SHORT})(?=\\s*$|\\s+(?:at\\s+)?\\d|\\s+${PARTS})`, (m, c) => ({ date: readDay(m[1]!, c)!.from, dateIsWeekday: true })],
  [`(?:on\\s+)?(?:the\\s+)?\\d{1,2}${TH}\\s+(?:of\\s+)?${MON}(?:,?\\s+\\d{4})?`, (m, c) => single(m[0]!, c)],
  [`(?:on\\s+)?${MON}\\s+\\d{1,2}${TH}(?:,?\\s+\\d{4})?`, (m, c) => single(m[0]!, c)],
  ['(?:on\\s+)?\\d{4}-\\d{2}-\\d{2}', (m, c) => single(m[0]!, c)],
  ['(?:on\\s+)?\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?', (m, c) => single(m[0]!, c)],
  [
    `(?:on\\s+)?the\\s+((?:\\d{1,2}(?:st|nd|rd|th)${AND})*\\d{1,2}(?:st|nd|rd|th))`,
    (m, c) => {
      const dates = (m[1]!.match(/\d{1,2}/g) ?? []).map(Number)
      if (dates.some((d) => d < 1 || d > 31)) return null
      return dates.length > 1 ? { monthDates: dates } : { date: nextMonthDate(c, dates[0]!)!, monthDates: dates }
    },
  ],

  // Times
  [
    `(?:(?:at|@)\\s*)?(\\d{1,2}(?:[:.]\\d{2})?)\\s*(?:-|–|to)\\s*\\d{1,2}(?:[:.]\\d{2})?\\s*${AP}`,
    (m) => {
      const t = readClock(`${m[1]}${m[2]}`, false)
      return t ? { times: [t] } : null
    },
  ],
  [`(?:(?:at|@)\\s*)?${TIMEISH}(?:${AND}(?:at\\s+)?${TIMEISH})*`, (m) => clocks(m[0]!, false)],
  [
    `(?:at|@)\\s*(?:${TIMEISH}|${BARE})(?:${AND}(?:${TIMEISH}|${BARE}))*(?!\\s*(?:st|nd|rd|th|%|/|days?|weeks?|months?|people|x\\b))`,
    (m) => clocks(m[0]!, true),
  ],
  [`(?:in\\s+the|at)\\s+${PARTS}`, (m, c) => ({ part: partClock(m[1]!, c) })],
  // "Morning run" is a title, "tomorrow morning" is a time
  [PARTS, (m, c, before) => (before && (before.date || before.weekdays || before.interval) ? { part: partClock(m[1]!, c) } : null)],
]

function counted(how: string, every: number, per: string): Found | null {
  const s = how.toLowerCase()
  const n = s === 'once' ? 1 : s === 'twice' ? 2 : s === 'thrice' ? 3 : num(/^(a couple of|\d+|[a-z]+)/.exec(s)![1]!)
  if (!n || (per === 'week' && n > 7) || (per === 'month' && n > 31) || (per === 'day' && n > 12)) return null
  return { count: { n, per: per as 'day' | 'week' | 'month', every } }
}

function span(a: number, b: number): Found | null {
  if (a < 1 || b < 1 || a > 31 || b > 31 || a === b) return null
  return { span: [a, b], interval: { n: 1, unit: 'month' } }
}

function monthDates(text: string, every: number): Found | null {
  const dates = (text.match(/\d{1,2}/g) ?? []).map(Number)
  if (!dates.length || dates.some((d) => d < 1 || d > 31)) return null
  return { monthDates: dates, interval: { n: every, unit: 'month' } }
}

function range(c: Scan, month: number, a: number, b: number, year?: string): Found | null {
  if (b <= a) return null
  const to = nextDate(c, month, b, year ? +year : undefined)
  return to ? { window: { from: makeDay(yearOf(to), month, a), to } } : null
}

function single(text: string, c: Scan): Found | null {
  const s = text.replace(/^on\s+/i, '')
  const d = readDay(s, c)
  return d && { date: d.from, dateHasYear: /\d{4}/.test(s) || /\/\d+\//.test(s) }
}

function clocks(text: string, bare: boolean): Found | null {
  const found: Clock[] = []
  for (const piece of text.replace(/^(?:at|@)\s*/i, '').split(/\s*(?:,\s*and\s+|,|&|\+|\band\b)\s*(?:at\s+)?/i)) {
    const t = readClock(piece, bare)
    if (!t) return null
    found.push(t)
  }
  if (!found.length) return null
  const lone = bare ? /^(?:at|@)\s*(\d{1,2})$/i.exec(text.trim()) : null
  return { times: found, ...(lone ? { bareHour: +lone[1]! } : {}) }
}

function shift(d: Day, n: number, unit: Unit): Day {
  if (unit === 'day') return addDays(d, n)
  if (unit === 'week') return addDays(d, n * 7)
  return addMonths(d, unit === 'month' ? n : n * 12)
}

const COMPILED = PATTERNS.map(
  ([source, handler]) => [new RegExp(`(?:${source})(?![\\p{L}\\d])`, 'iuy'), handler] as const,
)

const LEAD_IN = /^\s*(?:please\s+)?(?:remind me|reminder|remember)(?:\s+(?:to|about|that))?\s+/i

export function parse(input: string, context: ParseContext): Parsed {
  const local = context.zone.local(context.now)
  const c: Scan = { ...context, today: local.day, clock: local.clock }
  const ignore = new Set((context.ignore ?? []).map((s) => s.toLowerCase().trim()))

  const marks: Mark[] = []
  const all: Found = {}
  const tags: string[] = []
  let before: Found | null = null
  let beforeEnd = -1

  const lead = LEAD_IN.exec(input)
  let i = lead ? lead[0].length : 0
  while (i < input.length) {
    const startsWord = i === 0 || /[!#@]/.test(input[i]!) || !/[\p{L}\d]/u.test(input[i - 1]!)
    if (!startsWord || /\s/.test(input[i]!)) {
      i++
      continue
    }
    let best: { length: number; found: Found } | null = null
    for (const [pattern, handler] of COMPILED) {
      pattern.lastIndex = i
      const m = pattern.exec(input)
      if (!m || m[0].length <= (best?.length ?? 0)) continue
      if (ignore.has(m[0].toLowerCase().trim())) continue
      const adjacent = before && /^[\s,]*$/.test(input.slice(beforeEnd, i)) ? before : null
      const found = handler(m, c, adjacent)
      if (found) best = { length: m[0].length, found }
    }
    if (!best) {
      i++
      continue
    }
    const { tag, times, ...rest } = best.found
    if (tag) tags.push(tag.toLowerCase())
    if (times) all.times = [...(all.times ?? []), ...times]
    Object.assign(all, rest)
    marks.push({ start: i, end: i + best.length })
    before = best.found
    i += best.length
    beforeEnd = i
  }

  const title = cleanTitle(input, lead ? lead[0].length : 0, marks)
  return { title, rule: assemble(all, c, title), alert: all.alert ?? null, tags: [...new Set(tags)], marks }
}

/** The title without the matched parts */
function cleanTitle(input: string, from: number, marks: Mark[]): string {
  let out = ''
  let at = from
  for (const m of marks) {
    out += `${input.slice(at, m.start)} `
    at = m.end
  }
  out += input.slice(at)
  out = out.replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim()
  if (marks.length) {
    const edge = '(?:at|on|by|in|from|every|and|for|the|[,;:–-])'
    out = out.replace(new RegExp(`^(?:[,;:–-]\\s*)+`), '').replace(new RegExp(`(?:[\\s,]+${edge}|[,;:–-])+$`, 'i'), '')
  }
  out = out.trim()
  return out ? out[0]!.toUpperCase() + out.slice(1) : ''
}

const YEARLY_WORDS = /\b(?:birthday|bday|b-day|anniversary)\b/i
const EVENING_WORDS = /\b(?:dinner|supper|drinks|party|movie|film|cinema|concert|gig|show)\b/i

/** "At 8" means the next 8 o'clock, unless there's also a date */
function settleHour(f: Found, c: Scan, title: string): void {
  const h = f.bareHour
  if (h === undefined || h < 1 || h > 11 || f.times?.length !== 1) return
  const evening = minutesClock((h + 12) * 60)
  const dated = f.date || f.window || f.start || f.until
  const repeating = f.weekdays || f.interval || f.count || f.nth || f.span || f.monthDates || f.after
  if (EVENING_WORDS.test(title) && h >= 5) f.times = [evening]
  else if (!dated && !repeating) {
    const next = [minutesClock(h * 60), evening].find((t) => t > c.clock)
    if (next) f.times = [next]
  } else if (f.date === c.today && f.times[0]! <= c.clock && evening > c.clock) f.times = [evening]
}

function assemble(f: Found, c: Scan, title: string): Rule | null {
  settleHour(f, c, title)
  const times = [...new Set(f.times ?? (f.part ? [f.part] : []))].sort()
  const shared = {
    times,
    ...(f.until ? { until: f.until } : {}),
    ...(f.lead ? { lead: f.lead } : {}),
  }
  const from = f.start ?? c.today
  const monthEvery = f.interval?.unit === 'month' ? f.interval.n : 1

  if (f.after) return { ...shared, kind: 'after', every: f.after.n, unit: f.after.unit, from: f.date ?? from }

  if (f.count) {
    const { n, per, every } = f.count
    if (per === 'day') return { ...shared, times: times.length ? times : spread(n, c), kind: 'daily', every: 1, from }
    if (per === 'week') return { ...shared, kind: 'perweek', every, from, count: n, start: c.prefs.weekStart }
    return { ...shared, kind: 'permonth', every, from, count: n }
  }

  if (f.nth) return { ...shared, kind: 'nth', every: monthEvery, from, n: f.nth.n, day: f.nth.day }
  if (f.span) return { ...shared, kind: 'span', every: monthEvery, from, first: f.span[0], last: f.span[1] }

  if (f.weekdays) {
    const every = f.weekEvery ?? (f.interval?.unit === 'week' ? f.interval.n : 1)
    return { ...shared, kind: 'weekdays', every, from, days: f.weekdays }
  }

  // Two dates without a month ("on the 1st and 15th") mean every month
  if (f.monthDates && (f.interval?.unit === 'month' || f.monthDates.length > 1))
    return { ...shared, kind: 'dates', every: monthEvery, from, dates: f.monthDates }

  if (f.interval) {
    const { n, unit } = f.interval
    const start = f.date ?? from
    switch (unit) {
      case 'hour': {
        const first = clockMinutes(times[0] ?? c.prefs.morning)
        const list: Clock[] = []
        for (let t = first; t <= Math.max(first, 21 * 60); t += n * 60) list.push(minutesClock(t))
        return { ...shared, times: list, kind: 'daily', every: 1, from }
      }
      case 'day':
        return { ...shared, kind: 'daily', every: n, from: start }
      case 'week':
        if (f.date || n > 1) return { ...shared, kind: 'weekdays', every: n, from: start, days: [weekday(start)] }
        return { ...shared, kind: 'perweek', every: 1, from, count: 1, start: c.prefs.weekStart }
      case 'month':
        if (f.date || n > 1) return { ...shared, kind: 'dates', every: n, from: start, dates: [dateOf(start)] }
        return { ...shared, kind: 'permonth', every: 1, from, count: 1 }
      case 'year':
        return { ...shared, kind: 'yearly', every: n, from: c.today, month: monthOf(start), date: dateOf(start) }
    }
  }

  if (f.instant !== undefined) {
    const at = c.zone.local(f.instant)
    return { ...shared, times: [at.clock], kind: 'once', from: at.day, to: at.day }
  }

  if (f.date) {
    if (!f.dateHasYear && !f.dateIsWeekday && YEARLY_WORDS.test(title))
      return { ...shared, kind: 'yearly', every: 1, from: c.today, month: monthOf(f.date), date: dateOf(f.date) }
    // "Friday 6pm" on a Friday afternoon means today
    const today = f.dateIsWeekday && f.date === addDays(c.today, 7) && times.some((t) => t > c.clock)
    const day = today ? c.today : f.date
    return { ...shared, kind: 'once', from: day, to: day }
  }

  if (f.window) return { ...shared, kind: 'once', from: f.window.from, to: f.window.to }
  if (f.until) return { times, kind: 'once', from, to: f.until, ...(f.lead ? { lead: f.lead } : {}) }
  if (f.start) return { ...shared, kind: 'once', from: f.start, to: f.start }

  if (times.length) {
    const day = times.some((t) => t > c.clock) ? c.today : addDays(c.today, 1)
    return { ...shared, kind: 'once', from: day, to: day }
  }
  return null
}
