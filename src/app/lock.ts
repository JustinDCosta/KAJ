// App lock with fingerprint, face or PIN (Android only)
import { kaj } from './native'
import { signal } from './signal'

export const lock = signal(false)

/** Locks again after this long in the background */
const AWAY = 60_000
let left = 0
let asking = false

export async function unlock(): Promise<void> {
  if (asking) return
  asking = true
  const { ok } = await kaj.unlock().catch(() => ({ ok: false }))
  asking = false
  if (ok) lock.set(false)
}

export function startLock(isOn: () => boolean): void {
  if (isOn()) {
    lock.set(true)
    void unlock()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) left = Date.now()
    else if (isOn() && !asking && Date.now() - left > AWAY) {
      lock.set(true)
      void unlock()
    }
  })
}
