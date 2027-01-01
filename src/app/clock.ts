// Current time and the 12/24-hour setting
import { useMemo } from 'react'
import { MINUTE } from '../core/time'
import type { Prefs } from '../core/model'
import type { Voice } from '../core/describe'
import { here, stamp, useStore } from './store'
import { signal } from './signal'

const minute = signal(stamp())

function tick(): void {
  minute.set(stamp())
  setTimeout(tick, MINUTE - (Date.now() % MINUTE) + 20)
}
tick()
document.addEventListener('visibilitychange', () => document.hidden || minute.set(stamp()))

/** Changes every minute */
export const useNow = (): number => minute.use()
/** Updates the time right away */
export const touchNow = (): void => minute.set(stamp())

const parts = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'numeric' }).formatToParts(0).map((p) => p.type)
export const dayFirst = parts.indexOf('day') < parts.indexOf('month')

export const system = {
  /** Set by Android. In browsers it depends on the language. */
  h12: new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ?? false,
}
export const isH12 = (p: Prefs): boolean => (p.clock === 'auto' ? system.h12 : p.clock === '12')

export function useVoice(): Voice {
  const { prefs } = useStore()
  const { day } = here().local(useNow())
  const h12 = isH12(prefs)
  return useMemo(() => ({ today: day, h12 }), [day, h12])
}
