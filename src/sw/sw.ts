// Service worker: offline copy of the app and browser notifications
import type { Act } from '../app/acts'
import { db, type Reach } from '../app/db'
import { show } from '../app/notices'
import { DAY, MINUTE, zone } from '../core/time'

declare const self: ServiceWorkerGlobalScope
/** Filled in by the build */
declare const FILES: readonly string[]
declare const BUILD: string

const CACHE = `kaj-${BUILD}`
const SHELL = '/app'

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll([SHELL, ...FILES].map((f) => new Request(f, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('kaj-') && name !== CACHE) await caches.delete(name)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (e.request.mode === 'navigate') {
    // Only the app works offline, not the pages around it
    if (url.pathname === SHELL) e.respondWith(fresh(e.request))
    return
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request)))
})

/** Network first. Uses the cached copy after 2.5 seconds or without a connection. */
async function fresh(request: Request): Promise<Response> {
  const copy = await caches.match(SHELL)
  if (!copy) return fetch(request)
  const live = fetch(request).then((r) => (r.ok ? r : copy))
  const late = new Promise<Response>((done) => setTimeout(() => done(copy), 2500))
  return Promise.race([live, late]).catch(() => copy)
}

// Notifications

interface Ring {
  title: string
  body: string
  test?: true
  at?: number
  rid?: string
  key?: string
  group?: string
  level?: 'silent' | 'ring' | 'insist'
  /** From a tab without an account. The server doesn't know about it. */
  local?: true
}

self.addEventListener('push', (e) => {
  const ring = e.data?.json() as Ring | undefined
  if (!ring) return
  e.waitUntil(Promise.all([ringOut(ring), report()]))
})

self.addEventListener('message', (e) => e.waitUntil(ringOut(e.data as Ring)))

const post = (path: string, body: object): Promise<Response | null> =>
  fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null)

/** After sleep a push can arrive late, when the reminder is already done on another device */
async function isOver(ring: Ring): Promise<boolean> {
  if (ring.local || !ring.at || Date.now() - ring.at < 2 * MINUTE) return false
  const res = await post('/open', { group: ring.group })
  return res?.ok ? !((await res.json()) as { open: boolean }).open : false
}

async function ringOut(ring: Ring): Promise<void> {
  if (await isOver(ring)) return
  await show(self.registration, ring.title, {
    body: ring.body,
    icon: '/icon-192.png',
    badge: '/badge.png',
    // One per reminder, so the next occurrence replaces the old notification
    tag: ring.rid ?? 'kaj-test',
    renotify: ring.level !== 'silent',
    silent: ring.level === 'silent',
    requireInteraction: ring.level === 'insist',
    data: ring,
    actions: ring.test
      ? []
      : [
          { action: 'done', title: 'Done' },
          { action: 'hour', title: 'In an hour' },
        ],
  } as NotificationOptions)
}

/**
 * Renews the push registration about once a day. Otherwise the session would expire for people who only
 * use notifications, and the time zone would be wrong after travelling.
 */
async function report(moved = false): Promise<void> {
  const d = await db()
  const last = (await d.get('meta', 'reach')) as Reach | undefined
  const tz = zone().name
  if (!last || (!moved && last.tz === tz && Date.now() - last.at < DAY)) return
  const { pushManager } = self.registration
  const sub =
    (await pushManager.getSubscription()) ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: last.key }))
  const { p256dh, auth } = sub.toJSON().keys!
  const res = await post('/push', { endpoint: sub.endpoint, p256dh, auth, tz, h12: last.h12 })
  if (res?.ok) await d.put('meta', { ...last, tz, at: Date.now() }, 'reach')
}

/** Some browsers replace the subscription from time to time */
self.addEventListener('pushsubscriptionchange', (e) => (e as ExtendableEvent).waitUntil(report(true)))

self.addEventListener('notificationclick', (e) => {
  const ring = e.notification.data as Ring
  e.notification.close()
  if (ring.rid && ring.key && (e.action === 'done' || e.action === 'hour')) e.waitUntil(act(ring, e.action))
  else e.waitUntil(openApp(ring.rid))
})

async function act(ring: Ring, what: 'done' | 'hour'): Promise<void> {
  const at = Date.now()
  const made: Act = {
    rid: ring.rid!,
    key: ring.key!,
    at,
    day: zone().local(at).day,
    kind: what === 'done' ? 'done' : 'snooze',
    ...(what === 'hour' ? { until: at + 3_600_000 } : {}),
  }
  if (!ring.local && (await post('/act', { acts: [made] }))?.ok) return
  // The app reads it from here, at the latest when it's opened again
  await (await db()).add('acts', made)
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'acts' })
}

async function openApp(rid?: string): Promise<void> {
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const app = open.find((c) => new URL(c.url).pathname === SHELL)
  if (app) {
    await app.focus()
    app.postMessage({ type: 'show', rid })
  } else await self.clients.openWindow(rid ? `${SHELL}?show=${rid}` : SHELL)
}
