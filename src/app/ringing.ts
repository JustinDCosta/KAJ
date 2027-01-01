// Checks whether this device can show notifications. The home screen shows a warning if it can't.
import { zone } from '../core/time'
import { api } from './net'
import { db, type Reach } from './db'
import { isAndroid, kaj, type Permissions } from './native'
import { isH12 } from './clock'
import { show } from './notices'
import { getState, useStore } from './store'
import { signal } from './signal'

export interface Ringing {
  notifications: 'granted' | 'denied' | 'ask' | 'unsupported'
  /** Android only, always true in browsers */
  exact: boolean
  battery: boolean
  /** Browsers only: registered on the server */
  reached: boolean
  /** Switched off for this browser */
  muted: boolean
}

const MUTE = 'kaj.mute'
const canPush = !isAndroid && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function inBrowser(): Ringing['notifications'] {
  if (!canPush) return 'unsupported'
  return Notification.permission === 'default' ? 'ask' : Notification.permission
}

export const ringing = signal<Ringing>({
  notifications: isAndroid ? 'granted' : inBrowser(),
  exact: true,
  battery: true,
  reached: true,
  muted: !isAndroid && localStorage.getItem(MUTE) === '1',
})
const update = (fields: Partial<Ringing>) => ringing.set({ ...ringing.get(), ...fields })
export const takePermissions = (p: Permissions): void => update(p)

export function useRinging(): Ringing & { problem: string | null } {
  const r = ringing.use()
  const { reminders, account } = useStore()
  const timed = reminders.some((x) => !x.paused && x.rule.times.length > 0)
  let problem: string | null = null
  if (isAndroid) {
    if (r.notifications !== 'granted') problem = 'KAJ is not allowed to ring on this phone.'
    else if (!r.exact && timed) problem = 'This phone may ring late.'
  } else if (!r.muted) {
    if (r.notifications === 'unsupported') problem = 'KAJ cannot ring in this browser.'
    else if (r.notifications === 'ask') problem = 'KAJ cannot ring in this browser yet.'
    else if (r.notifications === 'denied') problem = 'This browser blocks KAJ from ringing.'
    else if (r.notifications === 'granted' && account && !r.reached) problem = 'This browser could not be set up to ring.'
  }
  return { ...r, problem }
}

export async function check(): Promise<void> {
  if (isAndroid) return takePermissions(await kaj.permissions())
  update({ notifications: inBrowser() })
  if (ringing.get().notifications === 'granted' && !ringing.get().muted) await subscribe()
}

/** Has to be called from a tap */
export async function allow(): Promise<void> {
  if (isAndroid) return takePermissions(await kaj.askNotifications())
  mute(false)
  await Notification.requestPermission()
  await check()
}

export function mute(on: boolean): void {
  if (on) localStorage.setItem(MUTE, '1')
  else localStorage.removeItem(MUTE)
  update({ muted: on })
  if (on) void unsubscribe()
  else void check()
}

/** Sends a test notification. Returns whether that worked. */
export async function test(): Promise<boolean> {
  if (isAndroid) {
    await kaj.testRing({ seconds: 5 })
    return true
  }
  if (getState().account) return (await api<{ sent: boolean }>('/push/test', {})).sent
  const sw = await navigator.serviceWorker.ready
  await show(sw, 'This is how KAJ rings', { body: 'While KAJ is open in this browser.', icon: '/icon-192.png', badge: '/badge.png' })
  return true
}

// Browsers

const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const text = (buffer: ArrayBuffer | null) =>
  buffer &&
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** Registers this browser on the server. Runs on every start because the address can change. */
async function subscribe(): Promise<void> {
  const { account, prefs } = getState()
  if (!account || !canPush) return
  try {
    const { push } = await api<{ push: string }>('/config')
    const sw = await navigator.serviceWorker.ready
    const key = bytes(push)
    let sub = await sw.pushManager.getSubscription()
    // Made for another server key, so it's useless
    if (sub && text(sub.options.applicationServerKey) !== push) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    const reach: Reach = { key: push, h12: isH12(prefs), tz: zone().name, at: Date.now() }
    await api('/push', {
      endpoint: sub.endpoint,
      p256dh: text(sub.getKey('p256dh')),
      auth: text(sub.getKey('auth')),
      tz: reach.tz,
      h12: reach.h12,
    })
    await (await db()).put('meta', reach, 'reach')
    update({ reached: true })
  } catch {
    // Without a connection we don't know, so keep the last state
    if (navigator.onLine) update({ reached: false })
  }
}

async function unsubscribe(): Promise<void> {
  await (await db()).delete('meta', 'reach')
  const sw = await navigator.serviceWorker?.getRegistration()
  await (await sw?.pushManager?.getSubscription())?.unsubscribe().catch(() => false)
  if (getState().account) await api('/push', undefined, 'DELETE').catch(() => undefined)
}
/** Called before logging out, so this browser doesn't ring for the old account */
export const forgetBrowser = async (): Promise<void> => {
  if (canPush) await unsubscribe()
}

/** Called after saving a reminder. Asks for permission the first time. */
export function askToRing(): void {
  const { notifications, muted } = ringing.get()
  if (notifications !== 'ask' || muted || localStorage.getItem('kaj.asked')) return
  localStorage.setItem('kaj.asked', '1')
  void allow().catch(() => undefined)
}
