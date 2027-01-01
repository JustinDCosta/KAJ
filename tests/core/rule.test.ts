import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { addDays, dateOf, dayInMonth, dayNum, daysBetween, monthIndex, monthOf, numDay, weekday, weekStartOf } from '../../src/core/time'
import { expand, reach, type Rule } from '../../src/core/rule'

const days = (r: Rule, a: string, b: string) => expand(r, a, b).map((o) => (o.from === o.to ? o.from : `${o.from}~${o.to}`))
const anyDay = fc.integer({ min: dayNum('2024-01-01'), max: dayNum('2032-01-01') }).map(numDay)

/** Slow but simple version for comparison, checks every single day */
function brute(a: string, b: string, yes: (d: string) => boolean): string[] {
  const out: string[] = []
  for (let d = a; d <= b; d = addDays(d, 1)) if (yes(d)) out.push(d)
  return out
}

describe('expand agrees with checking each day', () => {
  const range = fc.record({ from: anyDay, lead: fc.integer({ min: -60, max: 500 }), len: fc.integer({ min: 0, max: 400 }), every: fc.integer({ min: 1, max: 5 }) })

  it('daily', () => {
    fc.assert(
      fc.property(range, ({ from, lead, len, every }) => {
        const a = addDays(from, lead)
        const b = addDays(a, len)
        const want = brute(a, b, (d) => d >= from && daysBetween(from, d) % every === 0)
        expect(days({ kind: 'daily', every, from, times: [] }, a, b)).toEqual(want)
      }),
    )
  })

  it('weekdays', () => {
    fc.assert(
      fc.property(range, fc.uniqueArray(fc.integer({ min: 1, max: 7 }), { minLength: 1 }), ({ from, lead, len, every }, on) => {
        const a = addDays(from, lead)
        const b = addDays(a, len)
        const origin = weekStartOf(from)
        const want = brute(a, b, (d) => d >= from && on.includes(weekday(d)) && (daysBetween(origin, weekStartOf(d)) / 7) % every === 0)
        expect(days({ kind: 'weekdays', every, from, days: on, times: [] }, a, b)).toEqual(want)
      }),
    )
  })

  it('dates of the month, with long dates landing on the last day', () => {
    fc.assert(
      fc.property(range, fc.uniqueArray(fc.constantFrom(-1, 1, 5, 15, 28, 29, 30, 31), { minLength: 1 }), ({ from, lead, len, every }, dates) => {
        const a = addDays(from, lead)
        const b = addDays(a, len)
        const want = brute(
          a,
          b,
          (d) => d >= from && (monthIndex(d) - monthIndex(from)) % every === 0 && dates.some((n) => dayInMonth(monthIndex(d), n) === d),
        )
        expect(days({ kind: 'dates', every, from, dates, times: [] }, a, b)).toEqual(want)
      }),
    )
  })

  it('nth weekday of the month', () => {
    fc.assert(
      fc.property(range, fc.constantFrom(1, 2, 3, 4, -1), fc.integer({ min: 1, max: 7 }), ({ from, lead, len, every }, n, day) => {
        const a = addDays(from, lead)
        const b = addDays(a, len)
        const want = brute(a, b, (d) => {
          if (d < from || weekday(d) !== day || (monthIndex(d) - monthIndex(from)) % every !== 0) return false
          return n < 0 ? monthOf(addDays(d, 7)) !== monthOf(d) : Math.ceil(dateOf(d) / 7) === n
        })
        expect(days({ kind: 'nth', every, from, n, day, times: [] }, a, b)).toEqual(want)
      }),
    )
  })
})

describe('windows', () => {
  it('opens the 1st to 5th every month, including one already running', () => {
    const r: Rule = { kind: 'span', every: 1, from: '2027-01-03', first: 1, last: 5, times: [] }
    expect(days(r, '2027-01-03', '2027-03-31')).toEqual(['2027-01-01~2027-01-05', '2027-02-01~2027-02-05', '2027-03-01~2027-03-05'])
  })

  it('wraps into the next month', () => {
    const r: Rule = { kind: 'span', every: 1, from: '2027-01-01', first: 28, last: 3, times: [] }
    expect(days(r, '2027-01-28', '2027-02-27')).toEqual(['2027-01-28~2027-02-03'])
    expect(days(r, '2027-03-02', '2027-03-04')).toEqual(['2027-02-28~2027-03-03'])
  })

  it('asks for a fair share of a period that is nearly over', () => {
    const r: Rule = { kind: 'perweek', every: 1, from: '2027-01-01', count: 3, start: 1, times: [] }
    const [first, second] = expand(r, '2027-01-01', '2027-01-10')
    expect(first).toMatchObject({ from: '2026-12-28', to: '2027-01-03', need: 1 })
    expect(second).toMatchObject({ from: '2027-01-04', to: '2027-01-10', need: 3 })
  })

  it('never asks for more days than are left', () => {
    fc.assert(
      fc.property(anyDay, fc.integer({ min: 1, max: 7 }), fc.integer({ min: 1, max: 7 }), (from, count, start) => {
        for (const o of expand({ kind: 'perweek', every: 1, from, count, start, times: [] }, from, addDays(from, 20))) {
          const left = daysBetween(o.from > from ? o.from : from, o.to) + 1
          expect(o.need).toBeGreaterThanOrEqual(1)
          expect(o.need).toBeLessThanOrEqual(left)
        }
      }),
    )
  })

  it('stops at the end date', () => {
    const r: Rule = { kind: 'daily', every: 2, from: '2027-01-01', until: '2027-01-06', times: [] }
    expect(days(r, '2027-01-01', '2027-02-01')).toEqual(['2027-01-01', '2027-01-03', '2027-01-05'])
  })
})

it('reach always covers the next occurrence', () => {
  const rules: Rule[] = [
    { kind: 'daily', every: 9, from: '2024-01-01', times: [] },
    { kind: 'weekdays', every: 3, from: '2024-01-01', days: [7], times: [] },
    { kind: 'perweek', every: 4, from: '2024-01-01', count: 2, start: 7, times: [] },
    { kind: 'dates', every: 5, from: '2024-01-31', dates: [31], times: [] },
    { kind: 'nth', every: 1, from: '2024-01-31', n: 4, day: 3, times: [] },
    { kind: 'span', every: 2, from: '2024-01-31', first: 20, last: 2, times: [] },
    { kind: 'yearly', every: 2, from: '2024-02-29', month: 2, date: 29, times: [] },
  ]
  for (const r of rules)
    for (let d = '2025-01-01'; d < '2027-01-01'; d = addDays(d, 13))
      expect(expand(r, addDays(d, 1), addDays(d, reach(r))).length, `${r.kind} ${d}`).toBeGreaterThan(0)
})

it('gives each time of day its own occurrence', () => {
  const r: Rule = { kind: 'daily', every: 1, from: '2027-01-01', times: ['20:00', '08:00'] }
  expect(expand(r, '2027-01-01', '2027-01-01').map((o) => o.key)).toEqual(['2027-01-01T08:00', '2027-01-01T20:00'])
})

it('keeps 29 February birthdays on the 28th in short years', () => {
  const r: Rule = { kind: 'yearly', every: 1, from: '2027-01-01', month: 2, date: 29, times: [] }
  expect(days(r, '2027-01-01', '2028-12-31')).toEqual(['2027-02-28', '2028-02-29'])
})
