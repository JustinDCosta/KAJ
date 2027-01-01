// Switching between kinds of schedules
import { addDays, dateOf, monthOf, weekday, type Day } from '../../core/time'
import { repeats, type Rule } from '../../core/rule'

export type Tab = 'once' | 'day' | 'week' | 'month' | 'year' | 'after'
export const TABS: readonly (readonly [Tab, string])[] = [
  ['once', 'Once'],
  ['day', 'Day'],
  ['week', 'Week'],
  ['month', 'Month'],
  ['year', 'Year'],
  ['after', 'After'],
]

export type MonthTab = 'dates' | 'nth' | 'span' | 'permonth'

export function tabOf(r: Rule): Tab {
  switch (r.kind) {
    case 'someday':
    case 'once':
      return 'once'
    case 'daily':
      return 'day'
    case 'weekdays':
    case 'perweek':
      return 'week'
    case 'yearly':
      return 'year'
    case 'after':
      return 'after'
    default:
      return 'month'
  }
}

const shared = (r: Rule) => ({
  times: r.times,
  ...(r.lead ? { lead: r.lead } : {}),
  ...(r.until && repeats(r) ? { until: r.until } : {}),
})

/** First day of a schedule, kept when switching */
const anchor = (r: Rule, today: Day): Day => ('from' in r && r.from > today ? r.from : today)

export function toTab(r: Rule, tab: Tab, today: Day): Rule {
  const day = anchor(r, today)
  const common = shared(r)
  const every = 1
  switch (tab) {
    case 'once': {
      const { until: _, ...rest } = common
      return { kind: 'once', from: day, to: day, ...rest }
    }
    case 'day':
      return { kind: 'daily', every, from: day, ...common }
    case 'week':
      return { kind: 'weekdays', every, from: today, days: [weekday(day)], ...common }
    case 'month':
      return { kind: 'dates', every, from: today, dates: [dateOf(day)], ...common }
    case 'year':
      return { kind: 'yearly', every, from: today, month: monthOf(day), date: dateOf(day), ...common }
    case 'after':
      return { kind: 'after', every: 1, unit: 'week', from: day, ...common }
  }
}

export function toMonth(r: Rule, tab: MonthTab, today: Day): Rule {
  const common = { every: 'every' in r ? r.every : 1, from: today, ...shared(r) }
  const day = r.kind === 'dates' && r.dates[0]! > 0 ? r.dates[0]! : dateOf(anchor(r, today))
  switch (tab) {
    case 'dates':
      return { kind: 'dates', dates: [day], ...common }
    case 'nth':
      return { kind: 'nth', n: Math.min(4, Math.ceil(day / 7)), day: weekday(anchor(r, today)), ...common }
    case 'span':
      return { kind: 'span', first: 1, last: 5, ...common, times: common.times.slice(0, 1) }
    case 'permonth':
      return { kind: 'permonth', count: 2, ...common, times: common.times.slice(0, 1) }
  }
}

/** Adds or removes an entry, but never the last one */
export const flip = (list: readonly number[], n: number): number[] =>
  !list.includes(n) ? [...list, n] : list.length > 1 ? list.filter((x) => x !== n) : [...list]

/** A window has a single time for its notifications */
export const isWindow = (r: Rule): boolean =>
  (r.kind === 'once' && r.from !== r.to) || r.kind === 'span' || r.kind === 'perweek' || r.kind === 'permonth' || r.kind === 'after'

/** Default day: today, or tomorrow if it's late */
export const byDefault = (today: Day, clock: string): Rule => {
  const day = clock >= '21:30' ? addDays(today, 1) : today
  return { kind: 'once', from: day, to: day, times: [] }
}
