/**
 * Connects the web app to the Android side. Android gets a new plan after every change and returns what
 * was done in notifications.
 */
import { devicePlan } from '../core/agenda'
import { api, setToken } from './net'
import { isAndroid, kaj, type Launch } from './native'
import { keepForNextPhone, onSignedIn } from './account'
import { isH12, system, touchNow } from './clock'
import { back, open, show, stack, whenIn } from './nav'
import { takePermissions } from './ringing'
import { applyActs, getCursor, getState, here, onChange, saved, signOutLocally, stamp, unpack } from './store'
import { onEnded, syncNow } from './sync'
import { signal } from './signal'
import { setGrow, setNight } from './theme'

export const phone = signal({ lock: false, canLock: false, version: import.meta.env.VITE_VERSION })

let waiting: ReturnType<typeof setTimeout> | undefined
/** Sends the plan to Android */
function handOver(): void {
  clearTimeout(waiting)
  waiting = setTimeout(() => {
    const { ready, reminders, logs, prefs } = getState()
    if (!ready) return
    const plan = devicePlan({ reminders, logs, prefs, now: stamp(), zone: here(), h12: isH12(prefs) })
    void kaj.setPlan({ plan: JSON.stringify(plan), cursor: getCursor() })
  }, 250)
}

async function collect(): Promise<void> {
  const { parcels, acts } = await kaj.collect()
  await unpack(parcels)
  if (acts.length) {
    applyActs(acts)
    await saved()
    await kaj.collected({ acts })
  }
  touchNow()
}

function launch(l: Launch): void {
  if (l.kind === 'open') return
  whenIn(() => {
    if (l.kind === 'show') show(l.rid)
    else open({ name: 'write', text: l.text })
  })
}

export async function startPhone(): Promise<void> {
  if (!isAndroid) return
  const s = await kaj.start()
  system.h12 = s.h12
  setNight(s.night)
  setGrow(s.grow)
  phone.set({ lock: s.lock, canLock: s.canLock, version: s.version })
  takePermissions(s.permissions)
  setToken(s.token)
  // New phone, so ask for permissions again, even if there's data from a backup
  if (s.fresh) for (const key of ['kaj.restore', 'kaj.asked']) localStorage.removeItem(key)
  // Backups don't include the token, and without it the account can't be used
  if (getState().account && !s.token) await signOutLocally()

  await collect()
  handOver()
  onChange(handOver)
  onEnded(() => void kaj.setAccount({ token: '', email: '', api: '' }))
  onSignedIn(() => void reach())

  stack.watch(() => void kaj.setBack({ on: stack.get().some((e) => !e.closing) }))
  void kaj.addListener('back', back)
  void kaj.addListener('acts', () => void collect())
  // Android's plan may be older than the last change
  void kaj.addListener('wake', () => void syncNow().then(handOver))
  void kaj.addListener('launch', launch)
  void kaj.addListener('night', (e) => setNight(e.on))
  void kaj.addListener('resume', async ({ h12 }) => {
    system.h12 = h12
    takePermissions(await kaj.permissions())
    await collect()
    handOver()
  })
  launch(s.launch)
  if (!s.token) return
  void reach()
  if (!localStorage.getItem('kaj.restore')) void keepForNextPhone()
}

/** Registers for push messages. Without them, changes only arrive when the app opens or twice a day. */
export async function reach(): Promise<void> {
  try {
    const { push } = await api<{ push: string }>('/config')
    const { endpoint } = await kaj.registerPush({ key: push })
    await api('/push', { endpoint, p256dh: null, auth: null, tz: here().name, h12: isH12(getState().prefs) })
  } catch {
    // No Play services or no connection. Tries again on the next start.
  }
}
