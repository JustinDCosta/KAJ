// Texts for rules and states
import {
  addDays,
  dateOf,
  daysBetween,
  makeDay,
  monthOf,
  weekday,
  yearOf,
  type Clock,
  type Day,
  type Zone,
} from './time'
import { isCounted, type Rule, type Unit } from './rule'
import type { Reminder } from './model'
import type { Status } from './status'
import type { Nudge } from './nudges'

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

export interface Voice {
  today: Day
  /** 12-hour clock */
  h12: boolean
}

export const dayName = (n: number): string => WEEKDAYS[n - 1]!
export const shortDay = (n: number): string => WEEKDAYS[n - 1]!.slice(0, 3)

export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

export function sayClock(c: Clock, h12: boolean): string {
  if (!h12) return c
  const h = +c.slice(0, 2)
  const m = c.slice(3)
  return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'am' : 'pm'}`
}

/** "12 March", with the year if it's not the current one */
export function sayDate(d: Day, today: Day): string {
  const base = `${dateOf(d)} ${MONTHS[monthOf(d) - 1]}`
  return yearOf(d) === yearOf(today) ? base : `${base} ${yearOf(d)}`
}

/** "today", "tomorrow", "Tuesday", "12 March" */
export function sayDay(d: Day, today: Day): string {
  const n = daysBetween(today, d)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  if (n > 1 && n < 7) return dayName(weekday(d))
  if (n < -1 && n > -7) return `last ${dayName(weekday(d))}`
  return sayDate(d, today)
}

/** For past days: "yesterday", "Tuesday", "12 March" */
function sayPast(d: Day, today: Day): string {
  const n = daysBetween(d, today)
  return n === 1 ? 'yesterday' : n > 1 && n < 7 ? dayName(weekday(d)) : sayDate(d, today)
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

export function list(parts: string[]): string {
  if (parts.length < 2) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

const everyUnit = (n: number, unit: Unit): string =>
  n === 1 ? `every ${unit}` : n === 2 ? `every other ${unit}` : `every ${n} ${unit}s`

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

export function sayLead(minutes: number): string {
  if (minutes % 10080 === 0) return minutes === 10080 ? '1 week' : `${minutes / 10080} weeks`
  if (minutes % 1440 === 0) return minutes === 1440 ? '1 day' : `${minutes / 1440} days`
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`
  return `${minutes} minutes`
}

function sayDays(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join('')
  if (key === '12345') return 'weekday'
  if (key === '67') return 'Saturday and Sunday'
  return list([...days].sort((a, b) => a - b).map(dayName))
}

const sayMonthDate = (n: number): string => (n < 0 ? 'last day' : ordinal(n))

/** A rule without its times, lower case and without a full stop */
function sayWhen(r: Rule, v: Voice): string {
  switch (r.kind) {
    case 'someday':
      return 'no date'
    case 'once':
      if (r.from === r.to) return sayDay(r.from, v.today)
      if (r.from <= v.today) return `any day until ${sayDay(r.to, v.today)}`
      return `any day from ${sayDay(r.from, v.today)} to ${sayDay(r.to, v.today)}`
    case 'daily':
      return everyUnit(r.every, 'day')
    case 'weekdays': {
      const days = [...new Set(r.days)]
      if (r.every === 1) return days.length === 7 ? 'every day' : `every ${sayDays(days)}`
      const on = sayDays(days)
      return `${everyUnit(r.every, 'week')} on ${on === 'weekday' ? 'weekdays' : on}`
    }
    case 'perweek':
      if (r.count >= 7) return 'every day'
      return r.every === 1
        ? r.count === 1
          ? 'once a week, any day'
          : `any ${r.count} days a week`
        : `${times(r.count)} ${everyUnit(r.every, 'week')}, any day`
    case 'permonth':
      return r.every === 1
        ? r.count === 1
          ? 'once a month, any day'
          : `any ${r.count} days a month`
        : `${times(r.count)} ${everyUnit(r.every, 'month')}, any day`
    case 'dates': {
      const dates = [...new Set(r.dates)].sort((a, b) => (a < 0 ? 1 : b < 0 ? -1 : a - b)).map(sayMonthDate)
      return `on the ${list(dates)} of ${everyUnit(r.every, 'month')}`
    }
    case 'nth': {
      const n = r.n < 0 ? 'last' : ['first', 'second', 'third', 'fourth', 'fifth'][r.n - 1]
      return `on the ${n} ${dayName(r.day)} of ${everyUnit(r.every, 'month')}`
    }
    case 'span': {
      const end = r.last < 0 ? 'last day' : ordinal(r.last)
      const wraps = r.last > 0 && r.last < r.first
      const month = r.every === 1 ? 'each month' : everyUnit(r.every, 'month')
      return `any day from the ${ordinal(r.first)} to the ${end}${wraps ? ' of the next' : ''}, ${month}`
    }
    case 'yearly': {
      const date = `${r.date} ${MONTHS[r.month - 1]}`
      return r.every === 1 ? `every year on ${date}` : `${everyUnit(r.every, 'year')} on ${date}`
    }
    case 'after':
      return `${r.every === 1 ? `a ${r.unit}` : `${r.every} ${r.unit}s`} after you last did it`
  }
}

/** A rule as a full sentence */
export function saySentence(r: Rule, v: Voice): string {
  let text = capital(sayWhen(r, v))
  if (r.times.length) {
    const at = list([...r.times].sort().map((t) => sayClock(t, v.h12)))
    const window = isCounted(r) || (r.kind === 'once' && r.from !== r.to) || r.kind === 'span'
    text += window ? `, nudging at ${at}` : ` at ${at}`
  }
  if (r.until) text += `, until ${sayDate(r.until, v.today)}`
  return `${text}.`
}

/** Label at the right of a row: "20:30", "Tue 15:00", "by Tue", "1 of 3" */
export function dueLabel(r: Reminder, s: Status, v: Voice, z: Zone): string {
  if (r.paused) return 'paused'
  if (!s.occ || !s.needBy) return 'no date'

  if (s.snoozed !== null) {
    const at = z.local(s.snoozed)
    const clock = sayClock(at.clock, v.h12)
    return at.day === v.today ? clock : `${shortWhen(at.day, v.today)} ${clock}`
  }
  if (isCounted(r.rule) && !s.late) {
    // The first week or month can be shorter and need fewer days. "0 of 1" would look wrong then.
    if (s.occ.need !== r.rule.count) return `${times(s.left)} by ${shortWhen(s.occ.to, v.today)}`
    return `${s.done} of ${s.occ.need}`
  }

  const { from, to, time } = s.occ
  if (time) {
    const clock = sayClock(time, v.h12)
    if (from === v.today) return clock
    const n = daysBetween(v.today, from)
    return n > 0 && n >= 7 ? shortWhen(from, v.today) : `${shortWhen(from, v.today)} ${clock}`
  }
  if (from === to) return to === v.today ? 'any time' : shortWhen(to, v.today)
  return to === v.today ? 'last day' : `by ${shortWhen(to, v.today)}`
}

function shortWhen(d: Day, today: Day): string {
  const n = daysBetween(today, d)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  if (n > 1 && n < 7) return shortDay(weekday(d))
  const base = `${dateOf(d)} ${MONTHS[monthOf(d) - 1]!.slice(0, 3)}`
  return yearOf(d) === yearOf(today) ? base : `${base} ${yearOf(d)}`
}

export function sayAgo(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return min === 1 ? '1 minute ago' : `${min} minutes ago`
  const h = Math.floor(min / 60)
  if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The line below the large reminder */
export function lateLine(r: Reminder, s: Status, v: Voice, now: number): string {
  if (!s.occ) return ''
  const rule = repeatsLine(r.rule, v)
  const { from, to, time } = s.occ
  let when: string
  if (time) {
    when = from === v.today ? sayAgo(now - s.due) : `${capital(sayPast(from, v.today))} at ${sayClock(time, v.h12)}`
  } else if (from === to) {
    when = `From ${sayPast(to, v.today)}`
  } else {
    when = `Was due by ${sayPast(to, v.today)}`
  }
  const text = capital(when)
  return rule ? `${rule} ${text}.` : `${text}.`
}

const repeatsLine = (r: Rule, v: Voice): string => (r.kind === 'once' || r.kind === 'someday' ? '' : saySentence(r, v))

/** Notification text. The title is the reminder itself. */
export function nudgeBody(n: Nudge, r: Reminder, done: number, v: Voice, z: Zone): string {
  const { occ } = n
  const at = z.local(n.at)
  const left = daysBetween(at.day, occ.to)
  if (r.note && (n.why === 'time' || n.why === 'snooze')) return r.note

  if (isCounted(r.rule) && n.why !== 'snooze') {
    const period = r.rule.kind === 'perweek' ? 'this week' : 'this month'
    const days = left === 0 ? 'last day' : `${plural(left + 1, 'day')} left`
    return `${done} of ${occ.need} ${period}, ${days}`
  }
  switch (n.why) {
    case 'lead':
      return occ.time
        ? `${capital(sayDay(occ.from, at.day))} at ${sayClock(occ.time, v.h12)}`
        : capital(sayDay(occ.from, at.day))
    case 'time':
      return occ.time ? sayClock(occ.time, v.h12) : 'Now'
    case 'snooze':
      return 'You asked for this later'
    case 'open':
      return occ.from === occ.to ? 'Any time today' : `Any day until ${sayDay(occ.to, at.day)}`
    case 'mid':
      return left === 1 ? 'Due tomorrow' : `${plural(left, 'day')} left`
    case 'last':
      return occ.from === occ.to ? 'Still open today' : 'Last day'
    case 'late': {
      const day = occ.to
      if (day === at.day) return occ.time ? `Was due at ${sayClock(occ.time, v.h12)}` : 'Still open today'
      const past = sayPast(day, at.day)
      return `Was due ${past === 'yesterday' ? past : `on ${past}`}`
    }
  }
}

/** Date ranges for "this week" and "this month" */
export function thisWeek(today: Day, weekStart: number): { from: Day; to: Day } {
  const end = addDays(today, (weekStart + 6 - weekday(today) + 7) % 7)
  // If the week is almost over, use the next seven days
  return { from: today, to: daysBetween(today, end) < 2 ? addDays(today, 6) : end }
}

export function thisMonth(today: Day): { from: Day; to: Day } {
  const end = addDays(makeDay(yearOf(today) + (monthOf(today) === 12 ? 1 : 0), (monthOf(today) % 12) + 1, 1), -1)
  return { from: today, to: daysBetween(today, end) < 5 ? addDays(today, 29) : end }
}
