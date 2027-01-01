// Service worker registration, and notifications without an account
import { applyActs, getState, here, onChange, stamp } from './store'
import { isH12, touchNow } from './clock'
import { db } from './db'
import { look } from './notices'
import { entryOf, moments, openGroups } from '../core/agenda'
import { DAY, MINUTE } from '../core/time'
import { ringing } from './ringing'
import { open } from './nav'

/** Actions the service worker couldn't send */
async function collect(): Promise<void> {
  const d = await db()
  const acts = await d.getAll('acts')
  if (!acts.length) return
  applyActs(acts)
  await d.clear('acts')
  touchNow()
}

export function startWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  void navigator.serviceWorker.register('/sw.js', { scope: '/' })
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type: string; rid?: string }>) => {
    if (e.data.type === 'acts') void collect()
    if (e.data.type === 'show' && e.data.rid) open({ name: 'write', id: e.data.rid })
  })
  void collect()
  watchAlone()
  onChange(tidy)
}

let tidying: ReturnType<typeof setTimeout> | undefined
/** Removes notifications for reminders that were finished elsewhere */
function tidy(): void {
  clearTimeout(tidying)
  tidying = setTimeout(async () => {
    const sw = await navigator.serviceWorker.getRegistration()
    if (!sw) return
    await look(sw, (up) => {
      if (!up.length) return
      const { reminders, logs } = getState()
      const open = new Set(openGroups({ reminders, logs, now: stamp(), zone: here() }))
      for (const n of up) if (n.data?.group && !open.has(n.data.group)) n.close()
    })
  }, 400)
}

// Without an account

/** The server doesn't know guests, so an open tab has to notify them */
function watchAlone(): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  // Everything before this is handled
  let since = stamp()
  const check = () => {
    clearTimeout(timer)
    const now = stamp()
    if (isAlone()) {
      // After a long sleep, only show what came up in the last day
      const coming = moments(input(now), Math.max(since, now - DAY), now + MINUTE)
      const due = coming.filter((m) => m.at <= now)
      if (due.length) void ring(due)
      // Timers stop while the computer sleeps, so check at least once a minute
      timer = setTimeout(check, (coming[due.length]?.at ?? now + MINUTE) - now)
    }
    since = now
  }
  check()
  onChange(check)
}

const isAlone = () => getState().guest && !getState().account
const input = (now: number) => {
  const { reminders, logs, prefs } = getState()
  return { reminders, logs, prefs, now, zone: here(), h12: isH12(prefs) }
}

async function ring(due: ReturnType<typeof moments>): Promise<void> {
  touchNow()
  const { notifications, muted } = ringing.get()
  if (notifications !== 'granted' || muted) return
  const worker = (await navigator.serviceWorker.ready).active
  const all = input(stamp())
  const open = new Set(openGroups(all))
  // Only the latest one per reminder, and only if it's still open
  for (const { at, nudge } of new Map(due.map((m) => [m.nudge.rid, m])).values()) {
    const r = all.reminders.find((x) => x.id === nudge.rid)
    if (r && open.has(nudge.group)) worker?.postMessage({ ...entryOf(nudge, r, all.logs, all), at, local: true })
  }
}
