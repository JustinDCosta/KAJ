/**
 * Durable Object with the data of one user.
 *
 * Merges changes from all devices, tells the other devices about them and sends browser notifications.
 * Every user has a separate database, so a query can't return somebody else's data.
 */
import { DurableObject } from 'cloudflare:workers'
import { addDays, DAY, HOUR, zone } from '../src/core/time'
import { isCounted, reach } from '../src/core/rule'
import { logId, type Log, type Prefs, type Reminder } from '../src/core/model'
import { create, erase, merge, PREFS_ID, sameRec, toPrefs, toReminder, write, type Rec } from '../src/core/record'
import { devicePlan, entryOf, moments, openGroups, type DevicePlan } from '../src/core/agenda'
import { send, type PushTarget } from './push'
import type { Act, PushBody, SyncBody } from './schema'
import type { Env } from './env'

const PAGE = 1000
const MAX_RECORDS = 60_000
/** Pushes that couldn't be delivered in this time are dropped */
const STALE = 6 * HOUR
const TICK_GAP = 4_000

interface Device extends PushTarget {
  session: string
  kind: 'web' | 'android'
  tz: string
  h12: boolean
}

export interface SyncResult {
  cursor: number
  changes: Rec[]
  more: boolean
  now: number
}

type Row = Record<string, SqlStorageValue>

export class Space extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql
  private readonly lastTick = new Map<string, number>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rec (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, v TEXT NOT NULL, t TEXT NOT NULL, seq INTEGER NOT NULL,
        rid TEXT, key TEXT, day TEXT, at INTEGER, kind TEXT, deleted INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS rec_seq ON rec (seq);
      CREATE INDEX IF NOT EXISTS rec_log ON rec (rid, at) WHERE type = 'log';
      CREATE INDEX IF NOT EXISTS rec_type ON rec (type, deleted, at);
      CREATE TABLE IF NOT EXISTS device (
        session TEXT PRIMARY KEY, kind TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT, auth TEXT,
        tz TEXT NOT NULL, h12 INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL) STRICT;
    `)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  // Sync

  async sync(input: SyncBody, session: string): Promise<SyncResult> {
    const now = Date.now()
    const changed = this.apply(input.changes, now)
    if (changed) await this.changed(session, input.client)
    return this.since(input.cursor, now)
  }

  private since(cursor: number, now: number): SyncResult {
    const rows = this.sql
      .exec<Row>('SELECT id, type, v, t, seq FROM rec WHERE seq > ? ORDER BY seq LIMIT ?', cursor, PAGE + 1)
      .toArray()
    const page = rows.slice(0, PAGE)
    return {
      changes: page.map(readRec),
      cursor: page.length ? Number(page.at(-1)!.seq) : Math.min(cursor, this.meta('seq') ?? 0),
      more: rows.length > PAGE,
      now,
    }
  }

  /** Merges all records in one transaction. Returns whether something changed. */
  private apply(changes: Rec[], now: number): boolean {
    return this.ctx.storage.transactionSync(() => this.mergeIn(changes, now))
  }

  private mergeIn(changes: Rec[], now: number): boolean {
    let seq = this.meta('seq') ?? 0
    let size = this.meta('size') ?? 0
    const before = seq
    for (const incoming of changes) {
      // A device with a wrong clock must not win forever
      for (const field of Object.keys(incoming.t)) incoming.t[field] = Math.min(incoming.t[field]!, now)
      const mine = this.get(incoming.id)
      if (mine && mine.type !== incoming.type) continue
      const merged = mine ? merge(mine, incoming) : incoming
      if (mine && sameRec(mine, merged)) continue
      if (!mine && ++size > MAX_RECORDS) throw new Error('full')
      this.put(merged, ++seq)
    }
    if (seq === before) return false
    this.setMeta('seq', seq)
    this.setMeta('size', size)
    return true
  }

  private get(id: string): Rec | null {
    const row = this.sql.exec<Row>('SELECT id, type, v, t FROM rec WHERE id = ?', id).toArray()[0]
    return row ? readRec(row) : null
  }

  private put(r: Rec, seq: number): void {
    const log = r.type === 'log' ? (r.v as Partial<Log>) : null
    this.sql.exec(
      `INSERT OR REPLACE INTO rec (id, type, v, t, seq, rid, key, day, at, kind, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id,
      r.type,
      JSON.stringify(r.v),
      JSON.stringify(r.t),
      seq,
      log?.rid ?? null,
      log?.key ?? null,
      log?.day ?? null,
      log?.at ?? null,
      log?.kind ?? null,
      r.v.deleted ? 1 : 0,
    )
  }

  // Actions from notifications and widgets

  async act(acts: Act[], session: string): Promise<void> {
    const now = Date.now()
    const changes: Rec[] = []
    for (const a of acts) {
      const rec = this.get(a.rid)
      if (rec?.type !== 'reminder') continue
      const r = toReminder(rec)
      if (r.deleted) continue
      const at = Math.min(a.at, now)
      if (a.kind === 'snooze') {
        if (a.until) changes.push(write(rec, { snooze: { key: a.key, until: a.until } }, at))
        continue
      }
      const id = logId(r.id, a.key, a.day, isCounted(r.rule))
      if (a.kind === 'undo') {
        const log = this.get(id)
        if (log) changes.push(erase(log, at))
      } else {
        const fields = { rid: r.id, key: a.key, day: a.day, at, kind: a.kind, deleted: false }
        changes.push(create('log', id, fields, at))
      }
    }
    if (this.apply(changes, now)) await this.changed(session, '')
  }

  /** New plan for a phone, and the changes for when the app is opened */
  async device(acts: Act[], tz: string, h12: boolean, cursor: number, session: string): Promise<SyncResult & { plan: DevicePlan }> {
    const now = Date.now()
    if (acts.length) await this.act(acts, session)
    this.sql.exec('UPDATE device SET tz = ?, h12 = ? WHERE session = ?', tz, h12 ? 1 : 0, session)
    const reminders = this.reminders()
    const plan = devicePlan({ reminders, logs: this.logs(reminders), prefs: this.prefs(), now, zone: zone(tz), h12 })
    return { plan, ...this.since(cursor, now) }
  }

  /** Whether a notification is still valid for a device */
  async isOpen(group: string, session: string): Promise<boolean> {
    const tz = this.devices().find((d) => d.session === session)?.tz
    const reminders = this.reminders().filter((r) => group.startsWith(`${r.id}|`))
    return openGroups({ reminders, logs: this.logs(reminders), now: Date.now(), zone: zone(tz) }).includes(group)
  }

  // Reading

  private reminders(): Reminder[] {
    return this.sql
      .exec<Row>(`SELECT id, type, v, t FROM rec WHERE type = 'reminder' AND deleted = 0`)
      .toArray()
      .map((row) => toReminder(readRec(row)))
  }

  /** Only the history that is still needed: recent entries, and the last one for slow rules */
  private logs(reminders: Reminder[]): Log[] {
    const recent = Date.now() - 45 * DAY
    const rows = this.sql
      .exec<Row>(`SELECT id, rid, key, day, at, kind FROM rec WHERE type = 'log' AND deleted = 0 AND at > ?`, recent)
      .toArray()
    for (const r of reminders) {
      if (r.rule.kind !== 'after' && r.rule.kind !== 'once' && r.rule.kind !== 'someday' && reach(r.rule) < 40) continue
      rows.push(
        ...this.sql
          .exec<Row>(
            `SELECT id, rid, key, day, at, kind FROM rec
             WHERE type = 'log' AND rid = ? AND deleted = 0 AND at <= ? ORDER BY at DESC LIMIT 40`,
            r.id,
            recent,
          )
          .toArray(),
      )
    }
    return rows.map((row) => ({ ...row, deleted: false }) as unknown as Log)
  }

  private prefs(): Prefs {
    return toPrefs(this.get(PREFS_ID) ?? undefined)
  }

  async dump(): Promise<{ reminders: Reminder[]; history: Log[]; prefs: Prefs }> {
    const all = this.sql.exec<Row>(`SELECT id, type, v, t FROM rec WHERE deleted = 0 ORDER BY seq`).toArray().map(readRec)
    return {
      reminders: all.filter((r) => r.type === 'reminder').map(toReminder),
      history: all.filter((r) => r.type === 'log').map((r) => ({ ...r.v, id: r.id }) as Log),
      prefs: this.prefs(),
    }
  }

  async wipe(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, 'signed out')
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  // Telling other devices

  override async fetch(request: Request): Promise<Response> {
    const session = request.headers.get('x-session') ?? ''
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1], [session])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  override webSocketMessage(): void {
    // The socket only says that something changed, the data comes with the next sync
  }

  override webSocketClose(ws: WebSocket): void {
    try {
      ws.close()
    } catch {
      // Already closed
    }
  }

  private async changed(session: string, client: string): Promise<void> {
    const message = JSON.stringify({ seq: this.meta('seq') ?? 0, by: client })
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(message)
      } catch {
        // Connection lost. The device syncs when it reconnects.
      }
    }
    for (const d of this.devices('android')) {
      // Phones with the app open already know from the socket
      if (d.session !== session && this.ctx.getWebSockets(d.session).length === 0) this.ctx.waitUntil(this.tick(d))
    }
    await this.schedule()
  }

  /** Empty push that means "sync now", so Google never sees any content */
  private async tick(d: Device): Promise<void> {
    const last = this.lastTick.get(d.session) ?? 0
    const wait = last + TICK_GAP - Date.now()
    if (wait > 0) {
      if (last > Date.now()) return
      this.lastTick.set(d.session, Date.now() + wait)
      await new Promise((done) => setTimeout(done, wait))
    }
    this.lastTick.set(d.session, Date.now())
    if ((await send(d, null, { ttl: 86_400, urgent: true, topic: 'sync' }, this.env)) === 'gone') await this.forget(d.session)
  }

  // Web Push

  async subscribe(body: PushBody, session: string, kind: 'web' | 'android'): Promise<void> {
    this.sql.exec('DELETE FROM device WHERE endpoint = ?', body.endpoint)
    this.sql.exec(
      'INSERT OR REPLACE INTO device (session, kind, endpoint, p256dh, auth, tz, h12) VALUES (?, ?, ?, ?, ?, ?, ?)',
      session,
      kind,
      body.endpoint,
      body.p256dh,
      body.auth,
      body.tz,
      body.h12 ? 1 : 0,
    )
    await this.schedule()
  }

  /** Removes the push address of a device and closes its sockets */
  async forget(session: string): Promise<void> {
    this.sql.exec('DELETE FROM device WHERE session = ?', session)
    await this.schedule()
  }

  async signOut(sessions: string[]): Promise<void> {
    for (const session of sessions) {
      this.sql.exec('DELETE FROM device WHERE session = ?', session)
      for (const ws of this.ctx.getWebSockets(session)) ws.close(4001, 'signed out')
    }
    await this.schedule()
  }

  async testPush(session: string): Promise<boolean> {
    const d = this.devices().find((x) => x.session === session)
    if (!d) return false
    const payload = { title: 'This is how KAJ rings', body: 'Reminders will reach this browser.', test: true }
    return (await send(d, payload, { ttl: 60, urgent: true }, this.env)) === 'sent'
  }

  private devices(kind?: 'web' | 'android'): Device[] {
    return this.sql
      .exec<Row>('SELECT * FROM device')
      .toArray()
      .map((row) => ({ ...row, h12: row.h12 === 1 }) as unknown as Device)
      .filter((d) => !kind || d.kind === kind)
  }

  /** Rings after `from`, for each time zone in use */
  private upcoming(from: number, to: number) {
    const zones = new Map<string, Device[]>()
    for (const d of this.devices('web')) zones.set(d.tz, [...(zones.get(d.tz) ?? []), d])
    if (!zones.size) return []
    const reminders = this.reminders()
    const logs = this.logs(reminders)
    const prefs = this.prefs()
    const byId = new Map(reminders.map((r) => [r.id, r]))
    const out: { at: number; devices: Device[]; entry: (d: Device) => object }[] = []
    for (const [tz, devices] of zones) {
      const input = { reminders, logs, prefs, now: from, zone: zone(tz), h12: false }
      for (const { at, nudge } of moments(input, from, to)) {
        const entry = (d: Device) => entryOf(nudge, byId.get(nudge.rid)!, logs, { ...input, now: at, h12: d.h12 })
        out.push({ at, devices, entry })
      }
    }
    return out.sort((a, b) => a.at - b.at)
  }

  private async schedule(): Promise<void> {
    const now = Date.now()
    if (!this.devices('web').length) {
      await this.ctx.storage.deleteAlarm()
      this.setMeta('fired', now)
      return
    }
    const fired = this.meta('fired') ?? now
    const next = this.upcoming(fired, now + 8 * DAY)[0]
    if (!next || next.at > now) this.setMeta('fired', now)
    // Nothing in the next week, so check again then
    await this.ctx.storage.setAlarm(next ? Math.max(next.at, now) : now + 7 * DAY)
  }

  override async alarm(): Promise<void> {
    const now = Date.now()
    const fired = Math.max(this.meta('fired') ?? now, now - STALE)
    const due = this.upcoming(fired, now)
    this.setMeta('fired', now)
    await Promise.all(
      due.flatMap(({ at, devices, entry }) =>
        devices.map(async (d) => {
          // A closed laptop can still get it later that day. After that the text would be wrong.
          const z = zone(d.tz)
          const left = z.startOf(addDays(z.local(now).day, 1)) - now
          const result = await send(d, { ...entry(d), at }, { ttl: Math.floor(Math.max(HOUR, left) / 1000), urgent: true }, this.env)
          if (result === 'gone') this.sql.exec('DELETE FROM device WHERE session = ?', d.session)
        }),
      ),
    )
    await this.schedule()
  }

  // Helpers

  private meta(k: string): number | null {
    const row = this.sql.exec<Row>('SELECT v FROM meta WHERE k = ?', k).toArray()[0]
    return row ? Number(row.v) : null
  }

  private setMeta(k: string, v: number): void {
    this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, v)
  }
}

const readRec = (row: Row): Rec => ({
  id: String(row.id),
  type: row.type as Rec['type'],
  v: JSON.parse(String(row.v)) as Rec['v'],
  t: JSON.parse(String(row.t)) as Rec['t'],
})
