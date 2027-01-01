/**
 * Pages on top of the home screen. Each one is a step in the browser history, so the back button, the
 * back gesture and Escape do the same.
 */
import type { Rule } from '../core/rule'
import type { Alert } from '../core/model'
import { signal } from './signal'
import { getState, onChange } from './store'

/** A draft. Fields that weren't set by hand come from the text. */
export interface Form {
  text: string
  /** Phrases that belong to the title */
  ignore: string[]
  rule?: Rule
  alert?: Alert
  tags: string[]
  note: string
}

export type Screen =
  | { name: 'write'; text?: string; id?: string; form?: Form }
  | { name: 'later'; id: string }
  | { name: 'menu' }
  | { name: 'done' }
  | { name: 'find' }
  | { name: 'settings' }
  | { name: 'auth'; mode: 'up' | 'in' | 'recover' }
  | { name: 'key'; value: string; fresh: boolean }
  | { name: 'devices' }
  | { name: 'password' }
  | { name: 'newkey' }
  | { name: 'leave' }
  | { name: 'ringing' }
  | { name: 'licences' }

export interface Entry {
  id: number
  screen: Screen
  closing: boolean
}

/** Matches the closing transition in style.css */
const CLOSE = 340

export const stack = signal<readonly Entry[]>([])
let next = 1

const openOnes = () => stack.get().filter((e) => !e.closing)
export const depth = (): number => openOnes().length

function close(ids: readonly number[]): void {
  if (!ids.length) return
  stack.set(stack.get().map((e) => (ids.includes(e.id) ? { ...e, closing: true } : e)))
  setTimeout(() => stack.set(stack.get().filter((e) => !ids.includes(e.id))), CLOSE)
}

export function open(screen: Screen): void {
  stack.set([...stack.get(), { id: next++, screen, closing: false }])
  history.pushState({ depth: depth() }, '')
}

/** Replaces the top page */
export function swap(screen: Screen): void {
  const top = openOnes().at(-1)
  if (!top) return open(screen)
  stack.set([...stack.get(), { id: next++, screen, closing: false }])
  close([top.id])
}

export function back(): void {
  if (depth()) history.back()
}

/** Closes all pages */
export function home(): void {
  const n = depth()
  if (n) history.go(-n)
}

/** Waits until the welcome page and the recovery key are out of the way */
export function whenIn(go: () => void): void {
  const ready = () => Boolean(getState().account || getState().guest) && depth() === 0
  if (ready()) return go()
  const stops = [onChange, stack.watch].map((watch) =>
    watch(() => {
      if (!ready()) return
      for (const stop of stops) stop()
      // Wait until the last change is on screen
      setTimeout(go)
    }),
  )
}

/** Opens a reminder if it still exists */
export function show(id: string | undefined | null): boolean {
  if (!id || !getState().reminders.some((r) => r.id === id)) return false
  open({ name: 'write', id })
  return true
}

window.addEventListener('popstate', (e) => {
  const want = (e.state as { depth?: number } | null)?.depth ?? 0
  close(
    openOnes()
      .slice(want)
      .map((x) => x.id),
  )
})
// No page is open after a reload, even if the history has one
if ((history.state as { depth?: number } | null)?.depth) history.replaceState(null, '')
