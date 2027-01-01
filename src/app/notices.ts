/**
 * Shows and lists browser notifications, for the app and the service worker.
 *
 * Chrome loses a notification if getNotifications() is called while it's being shown. It's missing from
 * the list after that, and according to the Chromium source its buttons stop working. The lock prevents it.
 */
const LOCK = 'kaj-notices'

/** Several can be shown at the same time */
export async function show(where: ServiceWorkerRegistration, title: string, options: NotificationOptions): Promise<void> {
  const now = () => where.showNotification(title, options)
  try {
    await navigator.locks.request(LOCK, { mode: 'shared', signal: AbortSignal.timeout(2000) }, async () => {
      await now()
      await new Promise((done) => setTimeout(done, 1000))
    })
  } catch {
    // Show it anyway
    await now()
  }
}

/** Calls `then` with everything that is showing */
export const look = (where: ServiceWorkerRegistration, then: (up: Notification[]) => void): Promise<void> =>
  navigator.locks.request(LOCK, async () => then(await where.getNotifications()))
