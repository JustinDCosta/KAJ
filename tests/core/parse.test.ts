import { describe, expect, it } from 'vitest'
import { parse, type ParseContext, type Parsed } from '../../src/core/parse'
import { defaultPrefs } from '../../src/core/model'
import { saySentence } from '../../src/core/describe'
import { zone } from '../../src/core/time'

const z = zone('Europe/London')
// Friday 1 January 2027, 18:20
const base: ParseContext = { now: z.instant('2027-01-01', '18:20'), zone: z, prefs: defaultPrefs, dayFirst: true }
const at = (day: string, clock: string): ParseContext => ({ ...base, now: z.instant(day, clock) })
const read = (p: Parsed, today = '2027-01-01') => (p.rule ? saySentence(p.rule, { today, h12: false }) : '-')

const table: [string, string, string][] = [
  // Nothing about time
  ['buy milk', 'Buy milk', '-'],
  ['Remind me to call the bank', 'Call the bank', '-'],
  ['Buy 7 eggs', 'Buy 7 eggs', '-'],
  ['Read chapter 3', 'Read chapter 3', '-'],
  ['Morning run', 'Morning run', '-'],
  ['March in the parade', 'March in the parade', '-'],
  ['Return second book', 'Return second book', '-'],
  ['Buy sun cream', 'Buy sun cream', '-'],
  ['The cat sat on my notes', 'The cat sat on my notes', '-'],
  ['Order 2 tickets', 'Order 2 tickets', '-'],
  ['Watch 24', 'Watch 24', '-'],
  ['May need a new tyre', 'May need a new tyre', '-'],

  // One day
  ['call nadia at 20:30', 'Call nadia', 'Today at 20:30.'],
  ['call nadia 8:30pm', 'Call nadia', 'Today at 20:30.'],
  ['call nadia at 9am', 'Call nadia', 'Tomorrow at 09:00.'],
  ['dentist tomorrow 3pm', 'Dentist', 'Tomorrow at 15:00.'],
  ['dentist on tuesday at 15:00', 'Dentist', 'Tuesday at 15:00.'],
  ['dentist tue 15:00', 'Dentist', 'Tuesday at 15:00.'],
  ['meet sam friday 7pm', 'Meet sam', 'Today at 19:00.'],
  ['meet sam friday 5pm', 'Meet sam', '8 January at 17:00.'],
  ['meet sam next friday', 'Meet sam', '8 January.'],
  ['take bins out tonight', 'Take bins out', 'Today at 20:00.'],
  ['email prof tomorrow morning', 'Email prof', 'Tomorrow at 09:00.'],
  ['ring mum this evening', 'Ring mum', 'Today at 18:30.'],
  ['passport photo 15 jan', 'Passport photo', '15 January.'],
  ['passport photo jan 15th at noon', 'Passport photo', '15 January at 12:00.'],
  ['renew lease on the 5th', 'Renew lease', 'Tuesday.'],
  ['trip 5/3', 'Trip', '5 March.'],
  ['trip 2027-04-09', 'Trip', '9 April.'],
  ['visa 3 march 2028', 'Visa', '3 March 2028.'],
  ['check oven in 20 minutes', 'Check oven', 'Today at 18:40.'],
  ['check oven in 20 min', 'Check oven', 'Today at 18:40.'],
  ['call back in 2 hours', 'Call back', 'Today at 20:20.'],
  ['follow up in 3 days', 'Follow up', 'Monday.'],
  ['follow up in a week', 'Follow up', '8 January.'],
  ['call nadia at 8', 'Call nadia', 'Today at 20:00.'],
  ['standup at 9 tomorrow', 'Standup', 'Tomorrow at 09:00.'],
  ['dinner at 7 tomorrow', 'Dinner', 'Tomorrow at 19:00.'],
  ['yoga at 7 every day', 'Yoga', 'Every day at 07:00.'],
  ['pick up kids at 3', 'Pick up kids', 'Tomorrow at 15:00.'],
  ['meeting 3-4pm tomorrow', 'Meeting', 'Tomorrow at 15:00.'],

  // Windows
  ['water the plants this week', 'Water the plants', 'Any day until Sunday.'],
  ['clean garage sometime this month', 'Clean garage', 'Any day until 31 January.'],
  ['call plumber next week', 'Call plumber', 'Any day from Monday to 10 January.'],
  ['visit gran this weekend', 'Visit gran', 'Any day from tomorrow to Sunday.'],
  ['submit form by 15 jan', 'Submit form', 'Any day until 15 January.'],
  ['submit form by friday', 'Submit form', 'Any day until 8 January.'],
  ['submit form before tuesday', 'Submit form', 'Any day until Monday.'],
  ['finish essay within 3 days', 'Finish essay', 'Any day until Monday.'],
  ['book flights by the end of the month', 'Book flights', 'Any day until 31 January.'],
  ['do taxes between 3 and 7 march', 'Do taxes', 'Any day from 3 March to 7 March.'],
  ['camp 3-7 march', 'Camp', 'Any day from 3 March to 7 March.'],
  ['plant tomatoes in april', 'Plant tomatoes', 'Any day from 1 April to 30 April.'],

  // Every day
  ['stretch every day', 'Stretch', 'Every day.'],
  ['stretch daily at 7am', 'Stretch', 'Every day at 07:00.'],
  ['vitamins every morning', 'Vitamins', 'Every day at 09:00.'],
  ['take pills every day at 8 and 20', 'Take pills', 'Every day at 08:00 and 20:00.'],
  ['take pills 8am and 8pm every day', 'Take pills', 'Every day at 08:00 and 20:00.'],
  ['water the ferns every 3 days', 'Water the ferns', 'Every 3 days.'],
  ['water the ferns every other day', 'Water the ferns', 'Every other day.'],
  ['take 2 pills 3 times a day after meals', 'Take 2 pills after meals', 'Every day at 09:00, 14:00 and 18:30.'],
  ['drink water every 2 hours', 'Drink water', 'Every day at 09:00, 11:00, 13:00, 15:00, 17:00, 19:00 and 21:00.'],

  // Chosen days
  ['gym mon wed fri', 'Gym', 'Every Monday, Wednesday and Friday.'],
  ['physio on mon, wed and fri at 7am', 'Physio', 'Every Monday, Wednesday and Friday at 07:00.'],
  ['bins every friday at 18:00', 'Bins', 'Every Friday at 18:00.'],
  ['bins fridays 18:00', 'Bins', 'Every Friday at 18:00.'],
  ['standup weekdays 9:15', 'Standup', 'Every weekday at 09:15.'],
  ['standup mon-fri 9:15', 'Standup', 'Every weekday at 09:15.'],
  ['long run every weekend', 'Long run', 'Every Saturday and Sunday.'],
  ['recycling every other tuesday', 'Recycling', 'Every other week on Tuesday.'],
  ['payday every 2 weeks on friday', 'Payday', 'Every other week on Friday.'],
  ['call mum every sunday until march', 'Call mum', 'Every Sunday, until 31 March.'],

  // Counted
  ['gym 3x a week', 'Gym', 'Any 3 days a week.'],
  ['gym three times a week at 7am', 'Gym', 'Any 3 days a week, nudging at 07:00.'],
  ['run twice a week', 'Run', 'Any 2 days a week.'],
  ['practice guitar 4 days a week', 'Practice guitar', 'Any 4 days a week.'],
  ['call gran once a week', 'Call gran', 'Once a week, any day.'],
  ['call gran every week', 'Call gran', 'Once a week, any day.'],
  ['date night twice a month', 'Date night', 'Any 2 days a month.'],
  ['deep clean once every 2 weeks', 'Deep clean', 'Once every other week, any day.'],

  // Monthly and yearly
  ['pay rent on the 1st of every month', 'Pay rent', 'On the 1st of every month.'],
  ['pay rent every month on the 1st', 'Pay rent', 'On the 1st of every month.'],
  ['pay rent 1-5 every month', 'Pay rent', 'Any day from the 1st to the 5th, each month.'],
  ['pay rent between the 1st and 5th of every month', 'Pay rent', 'Any day from the 1st to the 5th, each month.'],
  ['invoice on the 1st and 15th', 'Invoice', 'On the 1st and 15th of every month.'],
  ['timesheet last day of the month', 'Timesheet', 'On the last day of every month.'],
  ['book club first tuesday of the month', 'Book club', 'On the first Tuesday of every month.'],
  ['team lunch last friday of every month at 1pm', 'Team lunch', 'On the last Friday of every month at 13:00.'],
  ['back up laptop monthly', 'Back up laptop', 'Once a month, any day.'],
  ['change filter every 3 months', 'Change filter', 'On the 1st of every 3 months.'],
  ["mum's birthday 12 march", "Mum's birthday", 'Every year on 12 March.'],
  ['car insurance every year on 20 june', 'Car insurance', 'Every year on 20 June.'],

  // After it is done
  ['change water filter 3 months after i last did it', 'Change water filter', '3 months after you last did it.'],
  ['haircut every 6 weeks after last', 'Haircut', '6 weeks after you last did it.'],
  ['descale kettle 30 days after done', 'Descale kettle', '30 days after you last did it.'],
]

describe('reading what people type', () => {
  it.each(table)('%s', (input, title, rule) => {
    const p = parse(input, base)
    expect([p.title, read(p)]).toEqual([title, rule])
  })
})

describe('extras', () => {
  it('picks up tags, alerts and notice', () => {
    expect(parse('gym 3x a week #health #Fitness', base).tags).toEqual(['health', 'fitness'])
    expect(parse('take meds at 9pm!', base)).toMatchObject({ title: 'Take meds', alert: 'insist' })
    expect(parse('take meds at 9pm keep ringing', base)).toMatchObject({ title: 'Take meds', alert: 'insist' })
    expect(parse('stretch at 9pm silently', base)).toMatchObject({ title: 'Stretch', alert: 'silent' })
    expect(parse('dentist tue 15:00 1 hour before', base)).toMatchObject({ title: 'Dentist', rule: { lead: 60 } })
    expect(parse("mum's birthday 12 march 3 days before", base).rule).toMatchObject({ kind: 'yearly', lead: 4320 })
  })

  it('leaves a phrase alone when asked to', () => {
    const p = parse('Watch Friday', { ...base, ignore: ['friday'] })
    expect(p).toMatchObject({ title: 'Watch Friday', rule: null, marks: [] })
  })

  it('marks exactly what it understood', () => {
    const text = 'Physio mon wed fri 7am'
    const p = parse(text, base)
    expect(p.marks.map((m) => text.slice(m.start, m.end))).toEqual(['mon wed fri', '7am'])
  })

  it('reads 5/3 the American way when told to', () => {
    expect(parse('trip 5/3', { ...base, dayFirst: false }).rule).toMatchObject({ from: '2027-05-03' })
  })

  it('handles the turn of the year and short months', () => {
    expect(read(parse('call bank on the 31st', at('2027-02-10', '10:00')), '2027-02-10')).toBe('28 February.')
    expect(read(parse('party 2 jan', at('2027-12-30', '10:00')), '2027-12-30')).toBe('Sunday.')
    expect(read(parse('tidy this week', at('2027-01-04', '10:00')), '2027-01-04')).toBe('Any day until Sunday.')
  })

  it('never throws and never loses words, whatever is typed', () => {
    const bits = ['every', 'the', '31st', 'of', 'feb', 'at', '25', '99:99', 'and', 'by', '-', '#', '!', 'in', 'a', 'week', '12', 'mon', 'to', '0', 'x', 'না', '🌱', 'until', 'between']
    for (let i = 0; i < 4000; i++) {
      const text = Array.from({ length: 1 + (i % 7) }, (_, j) => bits[(i * 7919 + j * 104729 + ((i * j) % 13)) % bits.length]).join(' ')
      const p = parse(text, base)
      for (const m of p.marks) expect(m.end).toBeGreaterThan(m.start)
      if (p.marks.length === 0 && !/^[\s\-–,;:]*$/.test(text)) expect(p.title.length).toBeGreaterThan(0)
      if (p.rule) expect(saySentence(p.rule, { today: '2027-01-01', h12: false })).not.toMatch(/undefined|NaN|null/)
    }
  })
})
