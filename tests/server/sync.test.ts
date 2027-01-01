import { env } from 'cloudflare:workers'
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create, erase, toReminder, write, type Rec } from '../../src/core/record'
import { newId, type Reminder } from '../../src/core/model'
import type { Rule } from '../../src/core/rule'
import type { DevicePlan } from '../../src/core/agenda'
import { HOUR, MINUTE, zone } from '../../src/core/time'
import { Device, someone } from './client'

const TZ = 'Asia/Dhaka'
const z = zone(TZ)
const T = (day: string, clock: string) => z.instant(day, clock)
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/'
// Client side of a push subscription, from RFC 8291
const KEYS = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
}

function reminder(title: string, rule: Rule, extra: Partial<Reminder> = {}, at = Date.now()): Rec {
  const { id = newId(), ...rest } = extra
  return create(
    'reminder',
    id,
    { title, note: '', rule, alert: 'ring', tags: [], snooze: null, paused: false, created: at, deleted: false, ...rest },
    at,
  )
}
const daily = (...times: string[]): Rule => ({ kind: 'daily', every: 1, from: '2027-01-01', times })

async function pair() {
  const email = someone()
  const web = new Device()
  const phone = new Device('android')
  const { key } = await web.signUp(email)
  await phone.logIn(email, key)
  const user = (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>())!.id
  return { web, phone, space: env.SPACE.getByName(user) }
}

/** Collects push requests instead of sending them */
let pushes: { url: string; headers: Headers; body: BodyInit | null | undefined }[] = []
let answer = 201
beforeEach(() => {
  pushes = []
  answer = 201
  vi.useFakeTimers({ toFake: ['Date'], now: T('2027-01-04', '08:00') })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    pushes.push({ url: String(input), headers: new Headers(init?.headers), body: init?.body as BodyInit })
    return new Response(null, { status: answer })
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('sync', () => {
  it('carries a reminder from one device to another', async () => {
    const { web, phone } = await pair()
    const milk = reminder('Milk', { kind: 'someday', times: [] })
    await web.sync([milk])
    const got = await phone.sync()
    expect(got.changes.map(toReminder)).toMatchObject([{ id: milk.id, title: 'Milk' }])
    expect((await phone.sync()).changes).toEqual([])
  })

  it('merges edits made offline on both sides', async () => {
    const { web, phone } = await pair()
    const base = reminder('Milk', { kind: 'someday', times: [] }, {}, Date.now() - 10_000)
    await web.sync([base])
    await phone.sync()
    await phone.sync([write(base, { title: 'Oat milk' }, Date.now() - 2000)])
    await web.sync([write(base, { paused: true, title: 'Whole milk' }, Date.now() - 5000)])
    for (const d of [web, phone]) {
      d.cursor = 0
      expect(toReminder((await d.sync()).changes[0]!)).toMatchObject({ title: 'Oat milk', paused: true })
    }
  })

  it('does not let a fast clock win for ever', async () => {
    const { web, phone } = await pair()
    const base = reminder('Milk', { kind: 'someday', times: [] }, {}, Date.now() - 10_000)
    await web.sync([write(base, { title: 'From the future' }, Date.now() + 9 * HOUR)])
    vi.setSystemTime(Date.now() + MINUTE)
    const [now] = (await phone.sync()).changes
    await phone.sync([write(now!, { title: 'Fixed' }, Date.now())])
    expect(toReminder((await web.sync()).changes.at(-1)!).title).toBe('Fixed')
  })

  it('deletes for good, text included', async () => {
    const { web, phone } = await pair()
    const r = reminder('Something private', { kind: 'someday', times: [] }, {}, Date.now() - 1000)
    await web.sync([r])
    await phone.sync()
    await web.sync([erase(r, Date.now())])
    const [gone] = (await phone.sync()).changes
    expect(toReminder(gone!)).toMatchObject({ deleted: true, title: '' })
    expect(JSON.stringify(gone)).not.toContain('private')
  })

  it('pages through a long history', async () => {
    const { web, phone } = await pair()
    for (let i = 0; i < 3; i++)
      await web.sync(Array.from({ length: 450 }, (_, n) => reminder(`r${i}-${n}`, { kind: 'someday', times: [] })))
    const first = await phone.sync()
    expect(first).toMatchObject({ more: true })
    const second = await phone.sync()
    expect(second.more).toBe(false)
    expect(new Set([...first.changes, ...second.changes].map((r) => r.id)).size).toBe(1350)
  })

  it('never mixes people up', async () => {
    const a = await pair()
    const b = await pair()
    const r = reminder('Mine', { kind: 'someday', times: [] })
    await a.web.sync([r])
    expect((await b.web.sync()).changes).toEqual([])
    // Same id, but every user has their own record
    await b.web.sync([write(r, { title: 'Not yours' }, Date.now() + 1)])
    a.phone.cursor = 0
    expect(toReminder((await a.phone.sync()).changes[0]!).title).toBe('Mine')
  })

  it('exports everything in plain JSON', async () => {
    const { web } = await pair()
    await web.sync([reminder('Milk', daily('09:00'))])
    expect(await web.json('/export')).toMatchObject({ app: 'KAJ', reminders: [{ title: 'Milk' }], history: [] })
  })
})

describe('the phone in the background', () => {
  const fetchAll = (d: Device, acts: object[] = [], cursor = 0) =>
    d.json<{ plan: DevicePlan; changes: Rec[]; cursor: number }>('/device', { acts, tz: TZ, h12: false, cursor })
  const ask = async (d: Device, acts: object[] = []) => (await fetchAll(d, acts)).plan

  it('brings the news along, so the app opens up to date', async () => {
    const { web, phone } = await pair()
    await web.sync([reminder('Milk', daily('09:00'))])
    const first = await fetchAll(phone)
    expect(first.changes.map(toReminder)).toMatchObject([{ title: 'Milk' }])
    await web.sync([reminder('Bread', daily('10:00'))])
    const second = await fetchAll(phone, [], first.cursor)
    expect(second.changes.map(toReminder)).toMatchObject([{ title: 'Bread' }])
    expect(second.cursor).toBeGreaterThan(first.cursor)
  })

  it('says which notifications may stay up', async () => {
    const { web, phone } = await pair()
    const pills = reminder('Pills', daily('09:00'))
    const gym = reminder('Gym', { kind: 'perweek', every: 1, from: '2027-01-04', count: 3, start: 1, times: [] })
    await web.sync([pills, gym])
    vi.setSystemTime(T('2027-01-04', '09:30'))
    const pillsNow = `${pills.id}|2027-01-04T09:00`
    const gymNow = `${gym.id}|2027-01-04~2027-01-10|2027-01-04`
    expect((await ask(phone)).open.sort()).toEqual([pillsNow, gymNow].sort())
    // Finished on another device
    await web.json('/act', { acts: [{ rid: gym.id, key: '2027-01-04~2027-01-10', day: '2027-01-04', at: Date.now(), kind: 'done' }] })
    expect((await ask(phone)).open).toEqual([pillsNow])
  })

  it('gets finished text for every coming moment', async () => {
    const { web, phone } = await pair()
    await web.sync([reminder('Pills', daily('09:00', '21:00'), { alert: 'insist' })])
    const plan = await ask(phone)
    expect(plan.entries.slice(0, 2)).toMatchObject([
      { at: T('2027-01-04', '09:00'), title: 'Pills', body: '09:00', level: 'insist', again: 10 },
      { at: T('2027-01-04', '18:30'), body: 'Was due at 09:00', level: 'ring' },
    ])
    expect(plan.widget).toMatchObject([{ title: 'Pills', clock: '09:00', by: false, due: T('2027-01-04', '09:00') }])
  })

  it('can finish and snooze without the app, and only once', async () => {
    const { web, phone } = await pair()
    const pills = reminder('Pills', daily('07:30'))
    await web.sync([pills])
    const act = { rid: pills.id, key: '2027-01-04T07:30', day: '2027-01-04', at: Date.now(), kind: 'done' }
    const plan = await ask(phone, [act, act])
    expect(plan.entries[0]).toMatchObject({ at: T('2027-01-05', '07:30') })
    const logs = (await web.sync()).changes.filter((r) => r.type === 'log')
    expect(logs).toHaveLength(1)
    const until = T('2027-01-05', '10:00')
    const snoozed = await ask(phone, [{ ...act, key: '2027-01-05T07:30', kind: 'snooze', until }])
    expect(snoozed.entries[0]).toMatchObject({ at: until, why: 'snooze' })
    await ask(phone, [{ ...act, kind: 'undo' }])
    expect((await web.sync()).changes.find((r) => r.type === 'log')?.v.deleted).toBe(true)
  })

  it('is woken when something changes elsewhere, with nothing readable', async () => {
    const { web, phone } = await pair()
    await phone.call('/push', { endpoint: `${ENDPOINT}phone`, p256dh: null, auth: null, tz: TZ, h12: false })
    await web.sync([reminder('Dentist', daily('15:00'))])
    await vi.waitFor(() => expect(pushes).toHaveLength(1))
    expect(pushes[0]).toMatchObject({ url: `${ENDPOINT}phone`, body: undefined })
    expect(pushes[0]!.headers.get('Authorization')).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/)
    pushes = []
    await phone.sync([reminder('From the phone itself', daily('16:00'))])
    expect(pushes).toEqual([])
  })
})

describe('browser push', () => {
  const subscribe = (d: Device, name = 'web') => d.call('/push', { endpoint: ENDPOINT + name, ...KEYS, tz: TZ, h12: false })

  it('rings on time, encrypted, and sets the next alarm', async () => {
    const { web, space } = await pair()
    expect((await subscribe(web)).status).toBe(200)
    await web.sync([reminder('Dentist', { kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['15:00'] })])
    const alarm = () => runInDurableObject(space, (_, state) => state.storage.getAlarm())
    expect(await alarm()).toBe(T('2027-01-04', '15:00'))
    vi.setSystemTime(T('2027-01-04', '15:00') + 800)
    await runDurableObjectAlarm(space)
    expect(pushes).toHaveLength(1)
    expect(pushes[0]!.headers.get('Content-Encoding')).toBe('aes128gcm')
    expect(new TextDecoder('latin1').decode(pushes[0]!.body as Uint8Array)).not.toContain('Dentist')
    // Can still be delivered until midnight
    expect(Number(pushes[0]!.headers.get('TTL'))).toBe(9 * 3600 - 1)
    // Nothing happened, so it comes back in the evening
    expect(await alarm()).toBe(T('2027-01-04', '18:30'))
  })

  it('knows what still needs saying, for a browser that hears late', async () => {
    const { web, phone } = await pair()
    await subscribe(web)
    const bins = reminder('Bins', { kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['15:00'] })
    const gym = reminder('Gym', { kind: 'perweek', every: 1, from: '2027-01-04', count: 3, start: 1, times: [] })
    await web.sync([bins, gym])
    vi.setSystemTime(T('2027-01-04', '17:00'))
    const open = async (group: string) => (await web.json<{ open: boolean }>('/open', { group })).open
    const { plan } = await phone.json<{ plan: DevicePlan }>('/device', { acts: [], tz: TZ, h12: false, cursor: 0 })
    expect(plan.open).toHaveLength(2)
    for (const group of plan.open) expect(await open(group)).toBe(true)
    await phone.call('/act', { acts: [{ rid: bins.id, key: '2027-01-04T15:00', day: '2027-01-04', at: Date.now(), kind: 'done' }] })
    expect(await open(`${bins.id}|2027-01-04T15:00`)).toBe(false)
    expect(await open('nothing|2027-01-04')).toBe(false)
    vi.setSystemTime(T('2027-01-05', '08:00'))
    expect(await open(plan.open.find((g) => g.startsWith(gym.id))!)).toBe(false)
  })

  it('stays silent once it is done', async () => {
    const { web, space } = await pair()
    await subscribe(web)
    const r = reminder('Dentist', { kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['15:00'] })
    await web.sync([r])
    await web.call('/act', { acts: [{ rid: r.id, key: '2027-01-04T15:00', day: '2027-01-04', at: Date.now(), kind: 'done' }] })
    vi.setSystemTime(T('2027-01-04', '15:01'))
    await runDurableObjectAlarm(space)
    expect(pushes).toEqual([])
  })

  it('keeps ringing when asked to, six times at most', async () => {
    const { web, space } = await pair()
    await subscribe(web)
    await web.sync([reminder('Oven', { kind: 'once', from: '2027-01-04', to: '2027-01-04', times: ['15:00'] }, { alert: 'insist' })])
    for (let i = 0; i < 9; i++) {
      vi.setSystemTime(T('2027-01-04', '15:00') + i * 10 * MINUTE + 500)
      await runDurableObjectAlarm(space)
    }
    expect(pushes).toHaveLength(6)
  })

  it('forgets a browser that is gone', async () => {
    const { web, space } = await pair()
    await subscribe(web)
    await web.sync([reminder('Dentist', daily('15:00'))])
    answer = 410
    vi.setSystemTime(T('2027-01-04', '15:00') + 10)
    await runDurableObjectAlarm(space)
    expect(pushes).toHaveLength(1)
    expect(await runInDurableObject(space, (_, state) => state.storage.getAlarm())).toBeNull()
  })

  it('refuses to post anywhere but a push service', async () => {
    const { web } = await pair()
    const res = await web.call('/push', { endpoint: 'https://internal.example/x', ...KEYS, tz: TZ, h12: false })
    expect(res.status).toBe(400)
  })

  it('refuses a time zone it does not know', async () => {
    const { web, phone } = await pair()
    expect((await web.call('/push', { endpoint: ENDPOINT, ...KEYS, tz: 'Mars/Base', h12: false })).status).toBe(400)
    expect((await phone.call('/device', { acts: [], tz: 'Mars/Base', h12: false, cursor: 0 })).status).toBe(400)
  })

  it('stops ringing in a browser nobody used for months', async () => {
    const { web, space } = await pair()
    await subscribe(web)
    await web.sync([reminder('Dentist', daily('15:00'))])
    expect(await runInDurableObject(space, (_, state) => state.storage.getAlarm())).not.toBeNull()
    vi.setSystemTime(Date.now() + 91 * 24 * HOUR)
    const worker = (await import('../../server/index')).default
    await worker.scheduled({} as ScheduledController, env as never)
    expect(await runInDurableObject(space, (_, state) => state.storage.getAlarm())).toBeNull()
    expect((await web.call('/me')).status).toBe(401)
  })

  it('stops ringing on a device that signed out', async () => {
    const { web, space } = await pair()
    await subscribe(web)
    await web.sync([reminder('Dentist', daily('15:00'))])
    await web.call('/auth/logout', {})
    expect(await runInDurableObject(space, (_, state) => state.storage.getAlarm())).toBeNull()
  })
})

describe('live updates', () => {
  it('tells other open devices, and only with a fresh ticket', async () => {
    const { web, phone } = await pair()
    const { ticket } = await phone.json<{ ticket: string }>('/live', {})
    const open = await phone.call(`/live?ticket=${ticket}`, undefined, { headers: { Upgrade: 'websocket' } })
    expect(open.status).toBe(101)
    const socket = open.webSocket!
    const heard: unknown[] = []
    socket.accept()
    socket.addEventListener('message', (e) => void heard.push(JSON.parse(String(e.data))))
    await web.sync([reminder('Milk', daily('09:00'))])
    await vi.waitFor(() => expect(heard).toEqual([{ seq: 1, by: 'web' }]))
    socket.close()

    const forged = ticket.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))
    expect((await phone.call(`/live?ticket=${forged}`, undefined, { headers: { Upgrade: 'websocket' } })).status).toBe(401)
    vi.setSystemTime(Date.now() + MINUTE)
    expect((await phone.call(`/live?ticket=${ticket}`, undefined, { headers: { Upgrade: 'websocket' } })).status).toBe(401)
  })
})
