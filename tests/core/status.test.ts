import { describe, expect, it } from 'vitest'
import { arrange, assess, type Status } from '../../src/core/status'
import { nudgesFor, outsideQuiet, windowDays } from '../../src/core/nudges'
import { dueLabel, nudgeBody } from '../../src/core/describe'
import { parse } from '../../src/core/parse'
import { defaultPrefs, logId, type Log, type Reminder } from '../../src/core/model'
import { isCounted, type Rule } from '../../src/core/rule'
import { DAY, zone } from '../../src/core/time'
import { create, toReminder, write } from '../../src/core/record'

const z = zone('Europe/London')
const T = (day: string, clock = '12:00') => z.instant(day, clock)

const make = (rule: Rule, extra: Partial<Reminder> = {}): Reminder => ({
  id: 'r', title: 'Thing', note: '', rule, alert: 'ring', tags: [], snooze: null, paused: false, created: 0, deleted: false, ...extra,
})
const said = (text: string, now: number) =>
  make(parse(text, { now, zone: z, prefs: defaultPrefs, dayFirst: true }).rule ?? { kind: 'someday', times: [] })
const done = (r: Reminder, key: string, day: string, kind: Log['kind'] = 'done'): Log => ({
  id: logId(r.id, key, day, isCounted(r.rule)), rid: r.id, key, day, at: T(day, '12:00'), kind, deleted: false,
})
const label = (r: Reminder, s: Status, now: number) => dueLabel(r, s, { today: z.local(now).day, h12: false }, z)
const see = (r: Reminder, logs: Log[], now: number) => {
  const s = assess(r, logs, now, z)
  return s.finished ? 'finished' : `${s.band}: ${label(r, s, now)}`
}

describe('nearness', () => {
  const fri = T('2027-01-01', '18:20')
  it.each([
    ['call nadia at 20:30', 'today: 20:30'],
    ['stretch today', 'today: any time'],
    ['dentist tue 15:00', 'week: Tue 15:00'],
    ['dentist tomorrow 15:00', 'week: tomorrow 15:00'],
    ['rent by tuesday', 'week: by Tue'],
    ['form by 15 jan', 'month: by 15 Jan'],
    ['passport by 30 april', 'later: by 30 Apr'],
    ['visa 3 march 2028', 'later: 3 Mar 2028'],
  ])('%s', (text, want) => expect(see(said(text, fri), [], fri)).toBe(want))

  it('puts undated things last', () => {
    expect(see(make({ kind: 'someday', times: [] }), [], fri)).toBe('later: no date')
  })
})

describe('a repeat written down after its time', () => {
  const wrote = T('2027-01-01', '18:20')
  const r = make({ kind: 'weekdays', every: 1, from: '2027-01-01', days: [1, 3, 5], times: ['07:00'] }, { since: wrote })
  it('starts with the next one', () => {
    expect(see(r, [], wrote)).toBe('week: Mon 07:00')
    expect(nudgesFor(r, [], wrote, wrote + 7 * DAY, z, defaultPrefs)[0]!.at).toBe(T('2027-01-04', '07:00'))
  })
  it('still counts today when it has no set time', () => {
    const daily = make({ kind: 'daily', every: 1, from: '2027-01-01', times: [] }, { since: wrote })
    expect(see(daily, [], wrote)).toBe('today: any time')
  })
  it('takes the time from the record, so every device agrees', () => {
    const rec = create('reminder', 'r', { rule: r.rule }, wrote)
    expect(toReminder(write(rec, { title: 'New name' }, wrote + DAY)).since).toBe(wrote)
  })
})

describe('an exact time', () => {
  const r = make({ kind: 'weekdays', every: 1, from: '2027-01-01', days: [5], times: ['18:00'] })
  it('needs you once it has passed, and stays until done', () => {
    expect(see(r, [], T('2027-01-01', '17:59'))).toBe('today: 18:00')
    expect(see(r, [], T('2027-01-01', '18:00'))).toBe('now: 18:00')
    expect(see(r, [], T('2027-01-04'))).toBe('now: 1 Jan 18:00')
  })
  it('moves on when done', () => {
    expect(see(r, [done(r, '2027-01-01T18:00', '2027-01-01')], T('2027-01-01', '18:05'))).toBe('month: 8 Jan')
  })
  it('is replaced by the next one instead of piling up', () => {
    expect(see(r, [], T('2027-01-08', '00:01'))).toBe('today: 18:00')
  })
  it('can be done early', () => {
    expect(see(r, [done(r, '2027-01-08T18:00', '2027-01-06')], T('2027-01-08', '19:00'))).toBe('month: 15 Jan')
  })
  it('steps through several times a day', () => {
    const pills = make({ kind: 'daily', every: 1, from: '2027-01-01', times: ['08:00', '20:00'] })
    expect(see(pills, [], T('2027-01-02', '09:00'))).toBe('now: 08:00')
    expect(see(pills, [done(pills, '2027-01-02T08:00', '2027-01-02')], T('2027-01-02', '09:00'))).toBe('today: 20:00')
    expect(see(pills, [], T('2027-01-02', '21:00'))).toBe('now: 20:00')
    expect(see(pills, [], T('2027-01-03', '00:10'))).toBe('today: 08:00')
  })
})

describe('a one-off', () => {
  const r = make({ kind: 'once', from: '2027-01-01', to: '2027-01-03', times: [] })
  it('never vanishes on its own', () => {
    expect(see(r, [], T('2027-01-03'))).toBe('today: last day')
    expect(see(r, [], T('2027-02-20'))).toBe('now: by 3 Jan')
    expect(see(r, [done(r, '2027-01-01~2027-01-03', '2027-01-02')], T('2027-01-02'))).toBe('finished')
  })
})

describe('3 days a week', () => {
  const r = make({ kind: 'perweek', every: 1, from: '2026-12-01', count: 3, start: 1, times: [] })
  const key = '2027-01-04~2027-01-10' // Monday to Sunday
  it('moves closer as the week runs out', () => {
    expect(see(r, [], T('2027-01-04'))).toBe('week: 0 of 3')
    expect(see(r, [], T('2027-01-08'))).toBe('today: 0 of 3')
    expect(see(r, [done(r, key, '2027-01-04')], T('2027-01-08'))).toBe('week: 1 of 3')
    expect(see(r, [done(r, key, '2027-01-04')], T('2027-01-09'))).toBe('today: 1 of 3')
  })
  it('counts a day once and rests after today', () => {
    const logs = [done(r, key, '2027-01-04'), done(r, key, '2027-01-04')]
    expect(new Set(logs.map((l) => l.id)).size).toBe(1)
    expect(see(r, [done(r, key, '2027-01-09')], T('2027-01-09'))).toBe('week: 1 of 3')
  })
  it('closes at three and opens again next week', () => {
    const logs = ['2027-01-04', '2027-01-05', '2027-01-06'].map((d) => done(r, key, d))
    expect(see(r, logs, T('2027-01-06'))).toBe('month: 0 of 3')
    expect(see(r, logs, T('2027-01-11'))).toBe('week: 0 of 3')
  })
})

describe('after it is done', () => {
  const r = make({ kind: 'after', every: 10, unit: 'day', from: '2027-01-01', times: [] })
  it('counts from the day it was really done', () => {
    expect(see(r, [], T('2027-01-01'))).toBe('today: any time')
    expect(see(r, [], T('2027-01-04'))).toBe('now: 1 Jan'.replace('1 Jan', '1 Jan'))
    const logs = [done(r, 'after:2027-01-01', '2027-01-04')]
    expect(see(r, logs, T('2027-01-04'))).toBe('month: 14 Jan')
    expect(see(r, logs, T('2027-01-14'))).toBe('today: any time')
  })
})

describe('snooze', () => {
  const r0 = make({ kind: 'once', from: '2027-01-01', to: '2027-01-01', times: ['18:00'] })
  it('moves one occurrence and nothing else', () => {
    const r = { ...r0, snooze: { key: '2027-01-01T18:00', until: T('2027-01-02', '09:00') } }
    expect(see(r, [], T('2027-01-01', '18:10'))).toBe('week: tomorrow 09:00')
    expect(see(r, [], T('2027-01-02', '09:00'))).toMatch(/^now/)
    const stale = { ...r0, snooze: { key: 'something else', until: T('2027-01-02', '09:00') } }
    expect(see(stale, [], T('2027-01-01', '18:10'))).toBe('now: 18:00')
  })
})

describe('arrange', () => {
  it('puts the latest arrival first in "now" and hides what is finished', () => {
    const now = T('2027-01-05')
    const a = make({ kind: 'once', from: '2027-01-02', to: '2027-01-02', times: [] }, { id: 'a' })
    const b = make({ kind: 'once', from: '2027-01-05', to: '2027-01-05', times: ['11:00'] }, { id: 'b' })
    const c = make({ kind: 'once', from: '2027-01-05', to: '2027-01-05', times: [] }, { id: 'c', paused: true })
    const d = make({ kind: 'once', from: '2027-01-05', to: '2027-01-05', times: [] }, { id: 'd' })
    const bands = arrange([a, b, c, d], [{ ...done(d, '2027-01-05', '2027-01-05'), rid: 'd' }], now, z)
    expect(bands.now.map((i) => i.reminder.id)).toEqual(['b', 'a'])
    expect(bands.today).toEqual([])
    expect(bands.later.map((i) => i.reminder.id)).toEqual(['c'])
  })
})

describe('nudges', () => {
  const list = (r: Reminder, logs: Log[], now: number, days = 10) =>
    nudgesFor(r, logs, now, now + days * DAY, z, defaultPrefs).map((n) => {
      const l = z.local(n.at)
      return `${l.day.slice(5)} ${l.clock} ${n.why} ${n.level}`
    })

  it('rings on the minute, then comes back', () => {
    const r = make({ kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['10:00'], lead: 60 })
    expect(list(r, [], T('2027-01-04', '08:00'), 20)).toEqual([
      '01-04 09:00 lead silent',
      '01-04 10:00 time ring',
      '01-04 18:30 late ring',
      '01-05 09:00 late ring',
      '01-06 09:00 late ring',
      '01-07 09:00 late ring',
      '01-11 09:00 late silent',
      '01-18 09:00 late silent',
    ])
  })

  it('starts soft in a window and gets louder', () => {
    const r = make({ kind: 'once', from: '2027-01-04', to: '2027-01-10', times: [] })
    expect(list(r, [], T('2027-01-04', '08:00'), 7)).toEqual([
      '01-04 09:00 open silent',
      '01-07 09:00 mid silent',
      '01-09 09:00 mid silent',
      '01-10 09:00 last ring',
      '01-10 18:30 last ring',
    ])
  })

  it('only speaks up about a weekly count when you fall behind', () => {
    const r = make({ kind: 'perweek', every: 1, from: '2026-12-01', count: 3, start: 1, times: [] })
    const key = '2027-01-04~2027-01-10'
    expect(list(r, [], T('2027-01-04', '08:00'), 7).slice(0, 5)).toEqual([
      '01-06 09:00 mid silent',
      '01-08 09:00 last ring',
      '01-08 18:30 last ring',
      '01-09 09:00 last ring',
      '01-09 18:30 last ring',
    ])
    const two = [done(r, key, '2027-01-04'), done(r, key, '2027-01-05')]
    expect(list(r, two, T('2027-01-05', '20:00'), 5)).toEqual(['01-10 09:00 last ring', '01-10 18:30 last ring'])
  })

  it('goes quiet when done, paused or snoozed', () => {
    const r = make({ kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['10:00'] })
    const now = T('2027-01-04', '08:00')
    expect(list(r, [done(r, '2027-01-04T10:00', '2027-01-04')], now)).toEqual([])
    expect(list({ ...r, paused: true }, [], now)).toEqual([])
    const until = T('2027-01-04', '14:00')
    expect(list({ ...r, snooze: { key: '2027-01-04T10:00', until } }, [], now, 2)).toEqual(['01-04 14:00 snooze ring', '01-05 09:00 late ring'])
  })

  it('stops chasing an old occurrence once the next one begins', () => {
    const r = make({ kind: 'daily', every: 1, from: '2027-01-01', times: ['08:00'] })
    expect(list(r, [], T('2027-01-04', '07:00'), 2)).toEqual([
      '01-04 08:00 time ring',
      '01-04 18:30 late ring',
      '01-05 08:00 time ring',
      '01-05 18:30 late ring',
    ])
  })

  it('says nothing about a later one that is already done', () => {
    const r = make({ kind: 'daily', every: 1, from: '2027-01-01', times: ['08:00'] })
    const early = [done(r, '2027-01-05T08:00', '2027-01-04')]
    expect(list(r, early, T('2027-01-04', '19:00'), 2)).toEqual(['01-06 08:00 time ring', '01-06 18:30 late ring'])
  })

  it('moves its own times out of quiet hours, never yours', () => {
    const p = { ...defaultPrefs, morning: '06:00' }
    expect(outsideQuiet('06:00', p)).toBe('07:00')
    expect(outsideQuiet('23:00', p)).toBe('07:00')
    expect(outsideQuiet('12:00', p)).toBe('12:00')
    const r = make({ kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['23:45'] })
    expect(list(r, [], T('2027-01-04', '20:00'), 1)[0]).toBe('01-04 23:45 time ring')
  })

  it('says something useful in every notification', () => {
    const now = T('2027-01-04', '08:00')
    for (const text of ['gym 3x a week', 'rent 1-5 every month', 'bins every friday at 18:00', 'tidy this week', 'call mum tomorrow', 'filter 10 days after done']) {
      const r = said(text, now)
      const all = nudgesFor(r, [], now, now + 40 * DAY, z, defaultPrefs)
      expect(all.length, text).toBeGreaterThan(0)
      for (const n of all) expect(nudgeBody(n, r, 0, { today: '2027-01-04', h12: false }, z)).toMatch(/^[A-Z0-9][^]*[a-z0-9]$/)
    }
  })
})

it('spaces window nudges sensibly at every length', () => {
  for (let n = 1; n <= 62; n++) {
    const days = windowDays(n)
    expect(days.every((d) => d >= 0 && d < n - 1)).toBe(true)
    expect(days.length).toBeLessThanOrEqual(4)
  }
})
