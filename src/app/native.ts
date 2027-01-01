// Interface to the Android plugin. In browsers these calls do nothing.
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Rec } from '../core/record'
import type { Act } from './acts'

export interface Permissions {
  notifications: 'granted' | 'denied' | 'ask'
  /** Exact alarms are allowed */
  exact: boolean
  /** Not restricted by battery saving */
  battery: boolean
}

/** Changes that Android fetched while the app was closed */
export interface Parcel {
  changes: Rec[]
  cursor: number
  now: number
}

/** Why the app was opened */
export interface Launch {
  kind: 'open' | 'add' | 'share' | 'show'
  text?: string
  rid?: string
}

interface KajPlugin {
  start(): Promise<{
    token: string
    email: string
    h12: boolean
    /** Dark mode */
    night: boolean
    /** Font scale of the system, 1 is normal */
    grow: number
    version: string
    lock: boolean
    canLock: boolean
    launch: Launch
    permissions: Permissions
    /** First start on this phone. There can still be reminders from a backup. */
    fresh: boolean
  }>
  /** Hides the splash screen */
  ready(): Promise<void>
  setAccount(o: { token: string; email: string; api: string }): Promise<void>
  /** `cursor` is the last synced change, Android continues from there */
  setPlan(o: { plan: string; cursor: number }): Promise<void>
  /** What happened while the app was closed. Acts are returned again until `collected` is called. */
  collect(): Promise<{ parcels: Parcel[]; acts: Act[] }>
  collected(o: { acts: Act[] }): Promise<void>
  permissions(): Promise<Permissions>
  askNotifications(): Promise<Permissions>
  openSettings(o: { page: 'exact' | 'battery' | 'notifications' }): Promise<void>
  testRing(o: { seconds: number }): Promise<void>
  registerPush(o: { key: string }): Promise<{ endpoint: string }>
  restoreCreate(o: { options: string }): Promise<{ response: string }>
  restoreGet(o: { options: string }): Promise<{ response: string }>
  restoreClear(): Promise<void>
  setLock(o: { on: boolean }): Promise<{ lock: boolean }>
  unlock(): Promise<{ ok: boolean }>
  haptic(o: { kind: 'tick' | 'done' | 'pick' | 'drop' }): Promise<void>
  /** Whether there's a page to close. If not, the back gesture leaves the app. */
  setBack(o: { on: boolean }): Promise<void>
  saveFile(o: { name: string; text: string }): Promise<void>
  pinWidget(): Promise<{ shown: boolean }>
  addListener(event: 'acts' | 'wake' | 'resume', fn: (e: { h12: boolean }) => void): Promise<PluginListenerHandle>
  addListener(event: 'launch', fn: (l: Launch) => void): Promise<PluginListenerHandle>
  addListener(event: 'night', fn: (e: { on: boolean }) => void): Promise<PluginListenerHandle>
  addListener(event: 'back', fn: () => void): Promise<PluginListenerHandle>
}

export const isAndroid = Capacitor.getPlatform() === 'android'
export const kaj = registerPlugin<KajPlugin>('Kaj')

/** Short vibration, Android only */
export function haptic(kind: 'tick' | 'done' | 'pick' | 'drop'): void {
  if (isAndroid) void kaj.haptic({ kind }).catch(() => undefined)
}
