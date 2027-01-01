import { useSyncExternalStore } from 'react'

/** A value that components can subscribe to */
export interface Signal<T> {
  get(): T
  set(next: T): void
  use(): T
  watch(fn: () => void): () => void
}

export function signal<T>(initial: T): Signal<T> {
  let value = initial
  const listeners = new Set<() => void>()
  const watch = (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  }
  const get = () => value
  return {
    get,
    watch,
    set(next) {
      if (Object.is(next, value)) return
      value = next
      for (const fn of listeners) fn()
    },
    use: () => useSyncExternalStore(watch, get),
  }
}
