// Data that gets stored
import type { Clock, Day } from './time'
import type { Rule } from './rule'

/** insist = keep ringing */
export type Alert = 'silent' | 'ring' | 'insist'

export interface Snooze {
  /** Only for this occurrence */
  key: string
  until: number
}

export interface Reminder {
  id: string
  title: string
  note: string
  rule: Rule
  alert: Alert
  tags: string[]
  snooze: Snooze | null
  paused: boolean
  created: number
  /** Last change of the rule. Times before that don't count. */
  since?: number
  deleted: boolean
}

/** A finished or skipped occurrence */
export interface Log {
  id: string
  /** Reminder id */
  rid: string
  key: string
  /** Local day */
  day: Day
  at: number
  kind: 'done' | 'skip'
  deleted: boolean
}

/** Synced settings */
export interface Prefs {
  /** Time of notifications for reminders without an exact time */
  morning: Clock
  /** Second notification on the last day */
  evening: Clock
  /** 1 = Monday */
  weekStart: number
  /** Minutes between rings for "keep ringing" */
  insistEvery: number
  /** Quiet hours. Exact times still ring. */
  quietFrom: Clock
  quietTo: Clock
  clock: 'auto' | '12' | '24'
  theme: 'auto' | 'light' | 'dark'
}

export const defaultPrefs: Prefs = {
  morning: '09:00',
  evening: '18:30',
  weekStart: 1,
  insistEvery: 10,
  quietFrom: '22:30',
  quietTo: '07:00',
  clock: 'auto',
  theme: 'auto',
}

/** Same id on every device, so finishing something twice only counts once */
export const logId = (rid: string, key: string, day: Day, counted: boolean): string =>
  counted ? `${rid}.${key}.${day}` : `${rid}.${key}`

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}
