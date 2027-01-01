import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { addDays, addMonths, dayInMonth, dayNum, daysBetween, monthIndex, numDay, weekday, weekStartOf, zone } from '../../src/core/time'

const anyDay = fc.integer({ min: dayNum('2000-01-01'), max: dayNum('2080-01-01') }).map(numDay)

describe('days', () => {
  it('matches the built-in calendar', () => {
    fc.assert(
      fc.property(anyDay, (d) => {
        const js = new Date(`${d}T00:00:00Z`).getUTCDay()
        expect(weekday(d)).toBe(js === 0 ? 7 : js)
        expect(numDay(dayNum(d))).toBe(d)
      }),
    )
  })

  it('finds the start of any week', () => {
    fc.assert(
      fc.property(anyDay, fc.integer({ min: 1, max: 7 }), (d, start) => {
        const s = weekStartOf(d, start)
        expect(weekday(s)).toBe(start)
        expect(daysBetween(s, d)).toBeGreaterThanOrEqual(0)
        expect(daysBetween(s, d)).toBeLessThan(7)
      }),
    )
  })

  it('clamps months to their last day', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28')
    expect(addMonths('2027-12-15', 1)).toBe('2028-01-15')
    expect(dayInMonth(monthIndex('2027-04-10'), -1)).toBe('2027-04-30')
  })
})

describe('time zones', () => {
  it('converts local times there and back', () => {
    const names = ['Europe/London', 'America/New_York', 'Asia/Dhaka', 'Asia/Kolkata', 'Australia/Lord_Howe', 'Pacific/Apia', 'America/St_Johns']
    fc.assert(
      fc.property(fc.constantFrom(...names), fc.integer({ min: 1.7e9, max: 2.2e9 }), (name, minute) => {
        const z = zone(name)
        const ms = minute * 1000 - ((minute * 1000) % 60_000)
        const l = z.local(ms)
        // If an hour exists twice, the first one may be used
        expect(z.local(z.instant(l.day, l.clock))).toEqual(l)
      }),
      { numRuns: 400 },
    )
  })

  it('moves a skipped time forward', () => {
    const z = zone('America/New_York')
    expect(z.local(z.instant('2027-03-14', '02:30'))).toEqual({ day: '2027-03-14', clock: '03:30' })
    expect(z.instant('2027-03-14', '10:00')).toBe(Date.parse('2027-03-14T14:00:00Z'))
  })

  it('uses the first one of a repeated time', () => {
    expect(zone('Europe/Berlin').instant('2027-10-31', '02:30')).toBe(Date.parse('2027-10-31T00:30:00Z'))
    expect(zone('America/New_York').instant('2027-11-07', '01:30')).toBe(Date.parse('2027-11-07T05:30:00Z'))
  })

  it('keeps 07:00 at 07:00 across a clock change', () => {
    const z = zone('Europe/London')
    for (let d = '2027-03-25'; d < '2027-04-02'; d = addDays(d, 1)) expect(z.local(z.instant(d, '07:00')).clock).toBe('07:00')
  })

  it('follows a change of the time zone while the app is open', () => {
    const home = process.env.TZ
    process.env.TZ = 'Europe/Paris'
    expect(zone().name).toBe('Europe/Paris')
    process.env.TZ = 'Asia/Tokyo'
    expect(zone().name).toBe('Asia/Tokyo')
    expect(zone()).toBe(zone('Asia/Tokyo'))
    if (home === undefined) delete process.env.TZ
    else process.env.TZ = home
  })

  it('falls back to UTC for an unknown zone', () => {
    expect(zone('Mars/Base').name).toBe('UTC')
  })
})
