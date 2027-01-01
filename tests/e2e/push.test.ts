// Browser notifications. Messages go directly to the service worker, the server part is in tests/server/sync.test.ts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Browser, BrowserContext, Page } from 'playwright'
import { add, BASE, closed, guest, launch, newEmail, person, problems, row, signUp } from './helpers'

let browser: Browser
beforeAll(async () => void (browser = await launch()))
afterAll(async () => {
  await browser.close()
  expect(problems).toEqual([])
})

/** Sends a push message through the DevTools protocol */
async function pushTo(page: Page, context: BrowserContext): Promise<(ring: object) => Promise<unknown>> {
  await page.evaluate(() => navigator.serviceWorker.ready)
  const cdp = await context.newCDPSession(page)
  const id = new Promise<string>((found) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) found(registrations[0].registrationId)
    }),
  )
  await cdp.send('ServiceWorker.enable')
  const registrationId = await id
  return (ring) => cdp.send('ServiceWorker.deliverPushMessage', { origin: BASE, registrationId, data: JSON.stringify(ring) })
}
/** Visible notifications. Uses the same lock as src/app/notices.ts. */
const up = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const sw = await navigator.serviceWorker.ready
    return navigator.locks.request('kaj-notices', async () => (await sw.getNotifications()).map((n) => `${n.title}: ${n.body}`))
  })

/** Clicks a button in the only notification */
const press = (context: BrowserContext, action: string) =>
  context.serviceWorkers()[0]!.evaluate(async (action) => {
    const self = globalThis as unknown as { registration: ServiceWorkerRegistration; dispatchEvent(e: Event): boolean }
    const [notification] = await self.registration.getNotifications()
    const Click = (globalThis as unknown as { NotificationEvent: new (type: string, init: object) => Event }).NotificationEvent
    self.dispatchEvent(new Click('notificationclick', { notification, action }))
  }, action)

/** Account with one reminder for today, and its push message */
async function withReminder(title: string) {
  const { page, context } = await person(browser)
  await context.grantPermissions(['notifications'], { origin: BASE })
  await signUp(page, newEmail())
  await add(page, `${title} today`)
  const synced = async () => (await (await page.request.get(`${BASE}/api/export`)).json()) as { reminders: { id: string; rule: { from: string } }[]; history: unknown[] }
  let all = await synced()
  while (!all.reminders.length) all = await synced()
  const [r] = all.reminders
  const ring = { title, body: 'Any time today', rid: r!.id, key: r!.rule.from, group: `${r!.id}|${r!.rule.from}`, level: 'ring', at: Date.now() }
  return { page, context, ring, synced, push: await pushTo(page, context) }
}

describe.concurrent('a browser', () => {
  it('shows a notification, and Done works without opening the app', async ({ expect }) => {
    const { page, context, ring, synced, push } = await withReminder('Water the plants')
    await push(ring)
    await expect.poll(() => up(page)).toEqual(['Water the plants: Any time today'])
    await press(context, 'done')
    await expect.poll(async () => (await synced()).history.length).toBe(1)
    await page.getByText('1 done today').waitFor()
    await expect.poll(() => up(page)).toEqual([])
    await context.close()
  })

  it('syncs Done later if it was pressed offline', async ({ expect }) => {
    const { page, context, ring, synced, push } = await withReminder('Call the bank')
    await push(ring)
    await expect.poll(async () => (await up(page)).length).toBe(1)
    await context.setOffline(true)
    await press(context, 'done')
    await page.getByText('1 done today').waitFor()
    expect((await synced()).history).toEqual([])
    await context.setOffline(false)
    await expect.poll(async () => (await synced()).history.length, { timeout: 20_000 }).toBe(1)
    await context.close()
  })

  it('ignores late messages about finished or deleted reminders', async ({ expect }) => {
    const { page, context, ring, synced, push } = await withReminder('Lock the shed')
    await page.getByRole('button', { name: /Done with Lock the shed|^Done$/ }).first().click()
    await page.getByText('1 done today').waitFor()
    await expect.poll(async () => (await synced()).history.length).toBe(1)
    const late = Date.now() - 20 * 60_000
    await push({ ...ring, at: late })
    await push({ ...ring, at: late, title: 'Something deleted', rid: 'gone', group: `gone|${ring.key}` })
    // This one still counts. When it's there, the others have been handled.
    await push({ ...ring, title: 'Just now', rid: undefined, group: undefined, at: Date.now() })
    await expect.poll(() => up(page)).toEqual(['Just now: Any time today'])
    await page.waitForTimeout(1000)
    expect(await up(page)).toEqual(['Just now: Any time today'])
    await context.close()
  })

  it('notifies people without an account while a tab is open', async ({ expect }) => {
    const { page, context } = await person(browser, { at: new Date(2027, 0, 11, 15, 50) })
    await context.grantPermissions(['notifications'], { origin: BASE })
    await guest(page)
    const sent: string[] = []
    context.on('request', (r) => r.url().includes('/api/') && sent.push(r.url()))
    await add(page, 'Tea at 16:00')
    await add(page, 'Post the parcel on Thursday at 11:00')
    await add(page, 'Call Nadia on Thursday at 12:30')
    await page.clock.fastForward('12:00')
    await expect.poll(() => up(page)).toEqual(['Tea: 16:00'])
    await press(context, 'done')
    await row(page, 'Tea').waitFor({ state: 'detached', timeout: 10_000 })
    // The computer sleeps for three days. Both reminders from that time have to show up.
    await page.clock.fastForward(3 * 86_400_000)
    await expect.poll(async () => (await up(page)).map((n) => n.split(':')[0]).sort()).toEqual(['Call Nadia', 'Post the parcel'])
    // The server must not know about any of this
    expect(sent).toEqual([])
    await context.close()
  })

  it('does not lose a notification when getNotifications() is called at the same time', async ({ expect }) => {
    const { page, context, ring, push } = await withReminder('Fold the washing')
    // The bug happens while Chrome saves the notification, so make that take longer
    const ballast = 'x'.repeat(900_000)
    for (const title of ['Ada', 'Ben', 'Cleo']) {
      const looking = page.evaluate(async () => {
        const sw = await navigator.serviceWorker.ready
        await navigator.locks.request('kaj-notices', async () => {
          for (const end = performance.now() + 700; performance.now() < end; ) {
            await sw.getNotifications()
            await new Promise((done) => setTimeout(done, 1))
          }
        })
      })
      await page.waitForTimeout(150)
      await push({ ...ring, title, rid: 'one', group: undefined, at: Date.now(), ballast })
      await looking
      await page.waitForTimeout(1000)
      expect(await up(page)).toEqual([`${title}: Any time today`])
    }
    await context.close()
  })

  it('shows a warning in browsers without push', async ({ expect }) => {
    const { page, context } = await person(browser)
    // Like on an iPhone before KAJ is added to the home screen
    await page.addInitScript(() => void delete (window as { PushManager?: unknown }).PushManager)
    await guest(page)
    await add(page, 'Call the bank today')
    await page.getByRole('button', { name: /KAJ cannot ring in this browser/ }).click()
    await page.getByText('This browser has no way to ring.').waitFor()
    await page.getByRole('button', { name: 'It does not have to ring here' }).click()
    await closed(page)
    expect(await page.getByText('KAJ cannot ring').count()).toBe(0)
    await context.close()
  })
})
