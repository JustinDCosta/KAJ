// Sync with the server
import { useSyncExternalStore } from 'react'
import { api, ApiError, liveUrl } from './net'
import { getCursor, getState, onWrite, pending, receive, signOutLocally } from './store'
import type { Rec } from '../core/record'

const BATCH = 400
const clientId = Math.random().toString(36).slice(2, 12)

export type SyncStatus = 'idle' | 'working' | 'offline' | 'error'
let status: SyncStatus = 'idle'
let lastSync = 0
const listeners = new Set<() => void>()
function setStatus(s: SyncStatus): void {
  if (s === status) return
  status = s
  for (const fn of listeners) fn()
}
export const useSyncStatus = (): SyncStatus =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    () => status,
  )

interface Answer {
  cursor: number
  changes: Rec[]
  more: boolean
  now: number
}

let running: Promise<void> | null = null
let again = false
let retry: ReturnType<typeof setTimeout> | undefined
let wait = 2000

/** Sends local changes and fetches new ones. If it's already running, it runs once more afterwards. */
export function syncNow(): Promise<void> {
  if (!getState().account) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  clearTimeout(retry)
  running = round()
    .then(() => {
      wait = 2000
      lastSync = Date.now()
      setStatus('idle')
    })
    .catch(async (e: unknown) => {
      const code = e instanceof ApiError ? e.code : 'server'
      if (code === 'signed-out') return ended()
      setStatus(code === 'offline' ? 'offline' : 'error')
      wait = Math.min(wait * 2, 5 * 60_000)
      retry = setTimeout(() => void syncNow(), e instanceof ApiError && e.wait ? e.wait * 1000 : wait)
    })
    .finally(() => {
      running = null
      if (again) {
        again = false
        void syncNow()
      }
    })
  return running
}

async function round(): Promise<void> {
  setStatus('working')
  for (let i = 0; i < 200; i++) {
    const sent = pending(BATCH)
    const res = await api<Answer>('/sync', { cursor: getCursor(), changes: sent, client: clientId })
    await receive(sent, res.changes, res.cursor, res.now)
    if (!res.more && pending(1).length === 0) return
  }
}

let endedHandlers: (() => void)[] = []
/** The session ended, because of a new password or a logout on another device */
export const onEnded = (fn: () => void): void => void (endedHandlers = [...endedHandlers, fn])
async function ended(): Promise<void> {
  closeLive()
  await signOutLocally()
  for (const fn of endedHandlers) fn()
}

// Live updates

let socket: WebSocket | null = null
let connecting = false
let beat: ReturnType<typeof setInterval> | undefined
let reconnect: ReturnType<typeof setTimeout> | undefined
let gap = 2000

async function openLive(): Promise<void> {
  if (socket || connecting || !getState().account || document.hidden || !navigator.onLine) return
  connecting = true
  try {
    const { ticket } = await api<{ ticket: string }>('/live', {})
    const ws = new WebSocket(liveUrl(ticket))
    socket = ws
    ws.onopen = () => {
      gap = 2000
      beat = setInterval(() => ws.send('ping'), 45_000)
    }
    ws.onmessage = (e) => {
      if (e.data === 'pong') return
      const { seq, by } = JSON.parse(String(e.data)) as { seq: number; by: string }
      if (by !== clientId && seq > getCursor()) void syncNow()
    }
    ws.onclose = (e) => {
      clearInterval(beat)
      if (socket === ws) socket = null
      if (e.code === 4001) void syncNow()
      else later()
    }
  } catch {
    later()
  } finally {
    connecting = false
  }
}

function later(): void {
  clearTimeout(reconnect)
  gap = Math.min(gap * 2, 2 * 60_000)
  reconnect = setTimeout(() => void openLive(), gap)
}

export function closeLive(): void {
  clearTimeout(reconnect)
  clearInterval(beat)
  const ws = socket
  socket = null
  if (ws) {
    ws.onclose = null
    ws.close()
  }
}

// When to sync

let soon: ReturnType<typeof setTimeout> | undefined
export function syncSoon(): void {
  clearTimeout(soon)
  soon = setTimeout(() => void syncNow(), 500)
}

/** Syncs and opens the live connection. Called on start and after logging in. */
export function wake(): void {
  void syncNow()
  void openLive()
}

let hiding: ReturnType<typeof setTimeout> | undefined
export function startSync(): void {
  onWrite(syncSoon)
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hiding)
    if (document.hidden) {
      // Send everything before the app is closed
      if (pending(1).length) void syncNow()
      hiding = setTimeout(closeLive, 30_000)
    } else if (Date.now() - lastSync > 3000) wake()
    else void openLive()
  })
  window.addEventListener('online', wake)
  window.addEventListener('offline', () => setStatus('offline'))
  setInterval(() => {
    if (!document.hidden && Date.now() - lastSync > 4 * 60_000) void syncNow()
  }, 60_000)
  wake()
}
