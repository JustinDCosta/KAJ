// Example data for Friday 1 January 2027, 18:20
import type { Seed } from './seed'

const at = (d: number, h: number) => new Date(2027, 0, 1 + d, h, 5).getTime()
export const LIFE: Seed[] = [
  { title: 'Take the bins out', rule: { kind: 'weekdays', every: 1, from: '2026-11-20', days: [5], times: ['18:00'] }, done: [{ key: '2026-12-25T18:00', day: '2026-12-25', at: at(-7, 18) }, { key: '2026-12-18T18:00', day: '2026-12-18', at: at(-14, 18) }] },
  { title: 'Call Nadia back', rule: { kind: 'once', from: '2027-01-01', to: '2027-01-01', times: ['20:30'] }, alert: 'insist' },
  { title: 'Stretch', rule: { kind: 'daily', every: 1, from: '2026-12-01', times: [] }, alert: 'silent', done: [-1, -2, -4, -5].map((n) => { const day = new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10); return { key: day, day, at: at(n, 9) } }) },
  { title: 'Water the ferns', rule: { kind: 'after', every: 5, unit: 'day', from: '2026-12-29', times: [] }, done: [{ key: 'after:2026-12-29', day: '2026-12-29', at: at(-3, 10) }] },
  { title: 'Dentist', rule: { kind: 'once', from: '2027-01-05', to: '2027-01-05', times: ['15:00'] }, note: 'Bring the insurance card', tags: ['health'] },
  { title: 'Pay rent', rule: { kind: 'span', every: 1, from: '2026-12-01', first: 1, last: 5, times: [] }, tags: ['money'] },
  { title: 'Gym', rule: { kind: 'perweek', every: 1, from: '2026-12-01', count: 3, start: 1, times: [] }, tags: ['health'], done: [{ key: '2026-12-28~2027-01-03', day: '2026-12-29', at: at(-3, 19) }] },
  { title: 'Scholarship form', rule: { kind: 'once', from: '2026-12-20', to: '2027-01-15', times: [] }, tags: ['study'] },
  { title: 'Back up laptop', rule: { kind: 'permonth', every: 1, from: '2026-12-01', count: 1, times: [] } },
  { title: 'Haircut', rule: { kind: 'once', from: '2027-01-01', to: '2027-01-30', times: [] } },
  { title: 'Renew passport', rule: { kind: 'once', from: '2027-01-01', to: '2027-04-30', times: [] }, tags: ['papers'] },
  { title: "Mum's birthday", rule: { kind: 'yearly', every: 1, from: '2026-12-01', month: 3, date: 12, times: [], lead: 10080 } },
  { title: 'Change water filter', rule: { kind: 'after', every: 3, unit: 'month', from: '2027-03-20', times: [] } },
  { title: 'Dentist check-up', rule: { kind: 'once', from: '2027-07-01', to: '2027-07-01', times: [] }, tags: ['health'] },
  { title: 'Read that book Omar lent me', rule: { kind: 'someday', times: [] } },
]
