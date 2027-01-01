// The examples on the website and in the store listing have to work
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parse } from '../../src/core/parse'
import { defaultPrefs } from '../../src/core/model'
import { zone } from '../../src/core/time'

const z = zone('Europe/London')
const now = z.instant('2027-01-01', '18:20')
const read = (text: string) => parse(text, { now, zone: z, prefs: defaultPrefs, dayFirst: true })
const page = readFileSync('index.html', 'utf8')

const promises: Record<string, object> = {
  'Call mum on Sunday': { title: 'Call mum', rule: { kind: 'once', from: '2027-01-03', to: '2027-01-03', times: [] } },
  'Dentist 5 march 3pm, remind me 2 hours before': { title: 'Dentist', rule: { kind: 'once', from: '2027-03-05', times: ['15:00'], lead: 120 } },
  'Gym 3 times a week': { title: 'Gym', rule: { kind: 'perweek', count: 3 } },
  'Rent between the 1st and 5th every month': { title: 'Rent', rule: { kind: 'span', first: 1, last: 5 } },
  'Water the ferns 5 days after I last did it': { title: 'Water the ferns', rule: { kind: 'after', every: 5, unit: 'day' } },
  'Feed the cat every day at 8 and 20, keep ringing': { title: 'Feed the cat', alert: 'insist', rule: { kind: 'daily', times: ['08:00', '20:00'] } },
  'Renew passport by 30 april': { title: 'Renew passport', rule: { kind: 'once', from: '2027-01-01', to: '2027-04-30' } },
  'Team lunch last friday of the month at noon': { title: 'Team lunch', rule: { kind: 'nth', n: -1, day: 5, times: ['12:00'] } },
  'Call Nadia tomorrow at 7': { title: 'Call Nadia', rule: { kind: 'once', from: '2027-01-02' } },
  'Pay rent between the 1st and 5th monthly': { title: 'Pay rent', rule: { kind: 'span', first: 1, last: 5 } },
  'Visa in 4 months': { title: 'Visa', rule: { kind: 'once', from: '2027-05-01', to: '2027-05-01' } },
}

it.each(Object.entries(promises))('%s', (text, want) => {
  expect(page).toContain(text)
  expect(read(text)).toMatchObject(want)
})

it('understands every example on the page', () => {
  const said = [...page.matchAll(/<dt>(.+?)<\/dt>|data-say>(.+?)<\/button>/g)].map((m) => m[1] ?? m[2])
  expect(said.length).toBeGreaterThan(8)
  for (const text of said) expect(Object.keys(promises)).toContain(text)
})

it('understands the examples in the store listing, and the texts fit the length limits', () => {
  const store = readFileSync('store/LISTING.md', 'utf8').replaceAll('\r', '')
  const examples = /TYPE IT AS A SENTENCE\n([\s\S]*?)\nYou can also/.exec(store)![1]!
  const said = [...examples.matchAll(/^• (.+)$/gm)].map((m) => m[1]!)
  expect(said.length).toBeGreaterThan(3)
  for (const text of said) expect(Object.keys(promises)).toContain(text)

  const [name, short, full] = [...store.matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]!.length)
  expect(name).toBeLessThanOrEqual(30)
  expect(short).toBeLessThanOrEqual(80)
  expect(full).toBeLessThanOrEqual(4000)
})
