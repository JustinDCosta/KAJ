/**
 * App state. All records are kept in memory and in IndexedDB.
 * Changes are applied right away and marked as dirty until the server has them.
 */
import { useSyncExternalStore } from 'react'
import { addDays, zone, type Zone } from '../core/time'
import { isCounted, repeats, type Rule } from '../core/rule'
import { defaultPrefs, logId, newId, type Log, type Prefs, type Reminder } from '../core/model'
import { create, erase, merge, PREFS_ID, sameRec, toLog, toPrefs, toReminder, write, type Rec } from '../core/record'
import { assess } from '../core/status'
import type { Act } from './acts'
import { db } from './db'

/** The session is in a cookie, or in encrypted storage on Android */
export interface Account {
  email: string
}

export interface State {
  ready: boolean
  /** Null without an account */
  account: Account | null
  /** Uses KAJ without an account */
  guest: boolean
  reminders: readonly Reminder[]
  logs: readonly Log[]
  prefs: Prefs
}

let state: State = { ready: false, account: null, guest: false, reminders: [], logs: [], prefs: defaultPrefs }
const recs = new Map<string, Rec>()
const dirty = new Set<string>()
let cursor = 0
/** Server time minus device time */
let drift = 0

const listeners = new Set<() => void>()
const writeListeners = new Set<() => void>()
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('kaj') : null

/** Timestamp for changes */
export const stamp = (): number => Date.now() + drift
export const here = (): Zone => zone()

function publish(next: Partial<State> = {}): void {
  const all = [...recs.values()]
  state = {
    ...state,
    reminders: all.filter((r) => r.type === 'reminder' && !r.v.deleted).map(toReminder),
    logs: all.filter((r) => r.type === 'log' && !r.v.deleted).map(toLog),
    prefs: toPrefs(recs.get(PREFS_ID)),
    ...next,
  }
  for (const fn of listeners) fn()
}

export const getState = (): State => state
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const onChange = subscribe
/** Called after local changes, for sync and alarms */
export const onWrite = (fn: () => void): void => void writeListeners.add(fn)

export const useStore = (): State => useSyncExternalStore(subscribe, getState)

// Loading

export async function load(): Promise<void> {
  const d = await db()
  const [all, ids, meta] = await Promise.all([
    d.getAll('rec'),
    d.getAllKeys('dirty'),
    Promise.all(['cursor', 'account', 'guest', 'drift'].map((k) => d.get('meta', k))),
  ])
  for (const r of all) recs.set(r.id, r)
  for (const id of ids) dirty.add(id)
  cursor = (meta[0] as number | undefined) ?? 0
  drift = (meta[3] as number | undefined) ?? 0
  publish({ ready: true, account: (meta[1] as Account | undefined) ?? null, guest: (meta[2] as boolean | undefined) ?? false })
}

/** Another tab saved something */
if (channel)
  channel.onmessage = async (e: MessageEvent<{ ids?: string[]; reload?: true }>) => {
    if (e.data.reload) return location.reload()
    const d = await db()
    for (const id of e.data.ids ?? []) {
      const r = await d.get('rec', id)
      if (r) recs.set(id, r)
      if (await d.get('dirty', id)) dirty.add(id)
      else dirty.delete(id)
    }
    cursor = ((await d.get('meta', 'cursor')) as number | undefined) ?? cursor
    publish()
  }

async function save(changed: Rec[], clean: string[] = [], meta: Record<string, unknown> = {}): Promise<void> {
  const d = await db()
  const tx = d.transaction(['rec', 'dirty', 'meta'], 'readwrite')
  for (const r of changed) {
    void tx.objectStore('rec').put(r)
    if (dirty.has(r.id)) void tx.objectStore('dirty').put(1, r.id)
  }
  for (const id of clean) void tx.objectStore('dirty').delete(id)
  for (const [k, v] of Object.entries(meta)) void tx.objectStore('meta').put(v, k)
  await tx.done
  const ids = [...new Set([...changed.map((r) => r.id), ...clean])]
  if (ids.length) channel?.postMessage({ ids })
}

let saving: Promise<void> = Promise.resolve()
/** Resolves when everything is saved */
export const saved = (): Promise<void> => saving

/** Changes made on this device */
function commit(...changed: Rec[]): void {
  const real = changed.filter((r) => {
    const old = recs.get(r.id)
    return !old || !sameRec(old, r)
  })
  if (!real.length) return
  for (const r of real) {
    recs.set(r.id, r)
    dirty.add(r.id)
  }
  publish()
  saving = save(real)
  for (const fn of writeListeners) fn()
}

// Sync

export const pending = (max: number): Rec[] => [...dirty].slice(0, max).flatMap((id) => recs.get(id) ?? [])
export const getCursor = (): number => cursor

/** Applies the answer of the server to `sent` */
export async function receive(sent: Rec[], changes: Rec[], next: number, serverNow: number): Promise<void> {
  const offset = serverNow - Date.now()
  drift = Math.abs(offset) > 5000 ? offset : 0
  const pushed = new Map(sent.map((r) => [r.id, r]))
  const clean: string[] = []
  // Not changed since it was sent, so the server's version counts
  const settled = (id: string) => pushed.has(id) && recs.get(id) === pushed.get(id)
  for (const id of pushed.keys())
    if (settled(id)) {
      dirty.delete(id)
      clean.push(id)
    }
  const changed: Rec[] = []
  for (const r of changes) {
    const mine = recs.get(r.id)
    const merged = !mine || clean.includes(r.id) ? r : merge(mine, r)
    if (mine && sameRec(mine, merged)) continue
    recs.set(r.id, merged)
    changed.push(merged)
  }
  cursor = next
  if (changed.length) publish()
  await save(changed, clean, { cursor, drift })
}

/** Applies changes that Android fetched while the app was closed */
export async function unpack(parcels: readonly { changes: Rec[]; cursor: number; now: number }[]): Promise<void> {
  for (const p of parcels) if (p.cursor > cursor) await receive([], p.changes, p.cursor, p.now)
}

// Account

/**
 * Reminders written without an account are kept and uploaded after logging in.
 * Switching from one account to another starts empty.
 */
export async function signIn(account: Account): Promise<void> {
  const d = await db()
  const previous = (await d.get('meta', 'lastEmail')) as string | undefined
  if (previous && previous !== account.email) await clearData()
  for (const r of recs.values()) dirty.add(r.id)
  cursor = 0
  publish({ account, guest: false })
  await save([...recs.values()], [], { cursor: 0, account, guest: false, lastEmail: account.email })
}

export async function startGuest(): Promise<void> {
  publish({ guest: true })
  rememberUser(true)
  await save([], [], { guest: true })
}

/** Lets the landing page redirect to the app */
export function rememberUser(on: boolean): void {
  if (on) localStorage.setItem('kaj.in', '1')
  else localStorage.removeItem('kaj.in')
}

async function clearData(): Promise<void> {
  recs.clear()
  dirty.clear()
  cursor = 0
  const d = await db()
  await Promise.all([d.clear('rec'), d.clear('dirty'), d.clear('acts')])
}

/** Deletes everything, without an account */
export async function startOver(): Promise<void> {
  await clearData()
  publish()
  channel?.postMessage({ reload: true })
}

/** Deletes everything on this device */
export async function signOutLocally(): Promise<void> {
  await clearData()
  const d = await db()
  await d.clear('meta')
  rememberUser(false)
  publish({ account: null, guest: false })
  channel?.postMessage({ reload: true })
}

// Reminders

export type Draft = Pick<Reminder, 'title' | 'note' | 'rule' | 'alert' | 'tags'>

export function addReminder(d: Draft): string {
  const at = stamp()
  const id = newId()
  commit(create('reminder', id, { ...d, snooze: null, paused: false, created: at, deleted: false }, at))
  return id
}

export function editReminder(id: string, fields: Partial<Omit<Reminder, 'id'>>): void {
  const r = recs.get(id)
  if (r) commit(write(r, fields, stamp()))
}

export function removeReminder(id: string): () => void {
  const r = recs.get(id)
  if (!r) return () => undefined
  commit(erase(r, stamp()))
  // Undo writes the old values as a new change
  return () => {
    const now = recs.get(id)
    if (now) commit(write(now, r.v, stamp()))
  }
}

export const logsOf = (id: string): Log[] => state.logs.filter((l) => l.rid === id)

function log(r: Reminder, key: string, kind: Log['kind'], at: number): () => void {
  const day = here().local(at).day
  const id = logId(r.id, key, day, isCounted(r.rule))
  const fields = { rid: r.id, key, day, at, kind, deleted: false }
  const old = recs.get(id)
  commit(old ? write(old, fields, stamp()) : create('log', id, fields, stamp()))
  return () => {
    const now = recs.get(id)
    if (now) commit(erase(now, stamp()))
  }
}

/** Finishes the current occurrence. Returns a function to undo it, or null if there was nothing to do. */
export function finish(id: string, kind: Log['kind'] = 'done'): (() => void) | null {
  const r = state.reminders.find((x) => x.id === id)
  if (!r) return null
  const at = stamp()
  const status = assess(r, logsOf(id), at, here())
  if (status.occ) return status.doneToday && kind === 'done' ? null : log(r, status.occ.key, kind, at)
  // Reminders without a date have one occurrence, called "done"
  return r.rule.kind === 'someday' ? log(r, 'done', kind, at) : null
}

export function snooze(id: string, until: number): () => void {
  const r = state.reminders.find((x) => x.id === id)
  const status = r && assess(r, logsOf(id), stamp(), here())
  if (!r || !status?.occ) return () => undefined
  const before = r.snooze
  editReminder(id, { snooze: { key: status.occ.key, until } })
  return () => editReminder(id, { snooze: before })
}

export const undoLog = (id: string): void => {
  const r = recs.get(id)
  if (r) commit(erase(r, stamp()))
}

/** Gives a reminder a new date. Returns a function to undo it. */
export function reschedule(id: string, rule: Rule): () => void {
  const r = state.reminders.find((x) => x.id === id)
  if (!r) return () => undefined
  const { rule: old, snooze: oldSnooze } = r
  editReminder(id, { rule, snooze: null })
  return () => editReminder(id, { rule: old, snooze: oldSnooze })
}

export function setPrefs(fields: Partial<Prefs>): void {
  const old = recs.get(PREFS_ID)
  commit(old ? write(old, fields, stamp()) : create('prefs', PREFS_ID, { ...fields }, stamp()))
}

/** Applies actions from notifications and the widget. Can safely run twice. */
export function applyActs(acts: readonly Act[]): void {
  for (const a of acts) {
    const r = state.reminders.find((x) => x.id === a.rid)
    if (!r) continue
    if (a.kind === 'snooze') {
      if (a.until) commit(write(recs.get(r.id)!, { snooze: { key: a.key, until: a.until } }, a.at))
      continue
    }
    const id = logId(r.id, a.key, a.day, isCounted(r.rule))
    const old = recs.get(id)
    if (a.kind === 'undo') {
      if (old) commit(erase(old, a.at))
    } else {
      const fields = { rid: r.id, key: a.key, day: a.day, at: a.at, kind: a.kind, deleted: false }
      commit(old ? write(old, fields, a.at) : create('log', id, fields, a.at))
    }
  }
}

/** New rule for a reminder that was dropped on a band, or null if that's not possible */
export function ruleFor(r: Reminder, from: string, to: string): Rule | null {
  if (repeats(r.rule)) return null
  const times = r.rule.times
  return from === to ? { kind: 'once', from, to, times } : { kind: 'once', from, to, times: [] }
}

export const tomorrow = (): string => addDays(here().local(Date.now()).day, 1)
