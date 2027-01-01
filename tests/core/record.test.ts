import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { create, erase, merge, sameRec, toReminder, write, type Rec } from '../../src/core/record'

const value = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 3 }), fc.record({ a: fc.integer(), b: fc.string() }))
const rec: fc.Arbitrary<Rec> = fc
  .dictionary(fc.constantFrom('title', 'note', 'rule', 'snooze'), fc.tuple(value, fc.integer({ min: 1, max: 6 })))
  .map((d) => ({
    id: 'x',
    type: 'reminder' as const,
    v: Object.fromEntries(Object.entries(d).map(([k, [v]]) => [k, v])),
    t: Object.fromEntries(Object.entries(d).map(([k, [, t]]) => [k, t])),
  }))

describe('merge', () => {
  it('does not depend on the order', () => {
    fc.assert(fc.property(rec, rec, (a, b) => sameRec(merge(a, b), merge(b, a))))
    fc.assert(fc.property(rec, rec, rec, (a, b, c) => sameRec(merge(merge(a, b), c), merge(a, merge(b, c)))))
  })

  it('changes nothing when applied twice', () => {
    fc.assert(fc.property(rec, rec, (a, b) => sameRec(merge(merge(a, b), b), merge(a, b))))
  })

  it('keeps edits to different fields from two devices', () => {
    const base = create('reminder', 'r', { title: 'Milk', paused: false }, 100)
    const phone = write(base, { title: 'Oat milk' }, 200)
    const web = write(base, { paused: true }, 150)
    expect(merge(phone, web).v).toMatchObject({ title: 'Oat milk', paused: true })
  })

  it('does not bring a deleted reminder back after an older edit', () => {
    const base = create('reminder', 'r', { title: 'Milk', deleted: false }, 100)
    const gone = erase(base, 300)
    const edited = write(base, { title: 'Bread' }, 200)
    const merged = toReminder(merge(edited, gone))
    expect(merged.deleted).toBe(true)
    expect(merged.title).toBe('')
  })
})

it('keeps the timestamp of unchanged fields and never goes back in time', () => {
  const a = create('reminder', 'r', { title: 'Milk' }, 100)
  expect(write(a, { title: 'Milk' }, 500).t.title).toBe(100)
  expect(write(a, { title: 'Bread' }, 50).t.title).toBe(101)
})
