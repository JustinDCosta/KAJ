// Accounts, sync between two devices, offline changes
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Browser } from 'playwright'
import { add, band, BASE, closed, guest, launch, logIn, newEmail, PASSWORD, person, problems, row, settings, signUp } from './helpers'

let browser: Browser
beforeAll(async () => void (browser = await launch()))
afterAll(async () => {
  await browser.close()
  expect(problems).toEqual([])
})

describe.concurrent('with an account', () => {
  it('keeps two devices the same, live', async ({ expect }) => {
    const [a, b] = await Promise.all([person(browser), person(browser, { width: 1280, height: 900 })])
    const email = newEmail()
    await signUp(a.page, email)
    await logIn(b.page, email)
    await b.page.locator('.dock').waitFor()
    await add(a.page, 'Buy oat milk tomorrow')
    await row(b.page, 'Buy oat milk').waitFor({ timeout: 8000 })
    await b.page.getByRole('button', { name: 'Done with Buy oat milk' }).click()
    await expect.poll(() => row(a.page, 'Buy oat milk').count(), { timeout: 8000 }).toBe(0)
    await Promise.all([a.context.close(), b.context.close()])
  })

  it('merges what two devices did offline', async ({ expect }) => {
    const [a, b] = await Promise.all([person(browser), person(browser)])
    const email = newEmail()
    await signUp(a.page, email)
    await add(a.page, 'Plan the trip tomorrow')
    await logIn(b.page, email)
    await row(b.page, 'Plan the trip').waitFor()

    await Promise.all([a.context.setOffline(true), b.context.setOffline(true)])
    // One changes the title, the other one the date. Both changes must be kept.
    await row(a.page, 'Plan the trip').locator('.open').click()
    await a.page.getByLabel('What to remember, and when').fill('Plan the trip to Porto')
    await a.page.getByRole('button', { name: 'Save', exact: true }).click()
    await add(a.page, 'Only on A, today')
    await row(b.page, 'Plan the trip').locator('.open').click()
    await b.page.getByRole('button', { name: 'This month' }).click()
    await b.page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => a.page.locator('.sky').innerText()).toContain('Offline')

    await Promise.all([a.context.setOffline(false), b.context.setOffline(false)])
    for (const { page } of [a, b]) {
      await expect.poll(() => row(page, 'Plan the trip to Porto').innerText(), { timeout: 12_000 }).toMatch(/by /)
      await row(page, 'Only on A').waitFor({ timeout: 12_000 })
    }
    await Promise.all([a.context.close(), b.context.close()])
  })

  it('opens without a connection', async ({ expect }) => {
    const { page, context } = await person(browser)
    await guest(page)
    await add(page, 'Ring the landlord tomorrow')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(1)
    await context.setOffline(true)
    await page.reload()
    await row(page, 'Ring the landlord').waitFor()
    await page.evaluate(() => document.fonts.load('600 20px "Archivo Variable"', 'KAJ…').then((f) => f.length)).then((n) => expect(n).toBeGreaterThan(0))
    await context.close()
  })

  it('takes along what was written before signing up', async ({ expect }) => {
    const { page, context } = await person(browser)
    await guest(page)
    await add(page, 'Return the drill tomorrow')
    const email = newEmail()
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.getByRole('button', { name: 'Create an account to sync' }).click()
    await page.getByLabel('Email').fill(email)
    await page.getByRole('button', { name: 'Make a strong one for me' }).click()
    const password = await page.getByLabel('Password', { exact: true }).inputValue()
    expect(password).toMatch(/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/)
    await page.locator('form').getByRole('button', { name: 'Create account' }).click()
    await page.locator('.keybox').waitFor()
    const other = await person(browser)
    await logIn(other.page, email, password)
    await row(other.page, 'Return the drill').waitFor()
    await Promise.all([context.close(), other.context.close()])
  })

  it('logs out cleanly, and refuses a wrong password', async ({ expect }) => {
    const { page, context } = await person(browser)
    const email = newEmail()
    await signUp(page, email)
    await add(page, 'Secret plan tomorrow')
    await settings(page)
    await page.getByRole('button', { name: 'Log out' }).click()
    await page.getByRole('heading', { name: 'Reminders that get louder' }).waitFor()
    const left = await page.evaluate(async () => {
      const d = await new Promise<IDBDatabase>((ok) => (indexedDB.open('kaj').onsuccess = (e) => ok((e.target as IDBOpenDBRequest).result)))
      const count = (s: string) => new Promise<number>((ok) => (d.transaction(s).objectStore(s).count().onsuccess = (e) => ok((e.target as IDBRequest<number>).result)))
      return [await count('rec'), await count('meta'), localStorage.getItem('kaj.in')]
    })
    expect(left).toEqual([0, 0, null])
    await logIn(page, email, 'not-the-password-1')
    await expect.poll(() => page.getByRole('alert').innerText()).toBe('That does not match an account.')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.locator('form').getByRole('button', { name: 'Log in' }).click()
    await row(page, 'Secret plan').waitFor()
    await context.close()
  })

  it('gets back in with the recovery key, and that key works once', async ({ expect }) => {
    const { page, context } = await person(browser)
    const email = newEmail()
    const key = await signUp(page, email)
    expect(key).toMatch(/^[2-9A-Z]{4}(-[2-9A-Z]{4}){5}$/)
    await add(page, 'Keep me tomorrow')
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/api/sync')).length)).toBeGreaterThan(1)

    const other = await person(browser)
    await other.page.goto(`${BASE}/app`)
    await other.page.getByRole('button', { name: 'Log in' }).click()
    await other.page.getByRole('button', { name: 'I forgot my password' }).click()
    await other.page.getByLabel('Email').fill(email)
    await other.page.getByLabel('Recovery key').fill(key.toLowerCase().replaceAll('-', ' '))
    await other.page.getByLabel('New password', { exact: true }).last().fill('copper-lantern-77-moss')
    await other.page.getByRole('button', { name: 'Set new password' }).click()
    const next = await other.page.locator('.keybox').innerText()
    expect(next).not.toBe(key)
    // The first device is logged out
    await page.getByRole('heading', { name: 'Reminders that get louder' }).waitFor({ timeout: 15_000 })
    await Promise.all([context.close(), other.context.close()])
  })

  it('manages devices', async ({ expect }) => {
    const [a, b] = await Promise.all([person(browser), person(browser)])
    const email = newEmail()
    await signUp(a.page, email)
    await logIn(b.page, email)
    await b.page.locator('.dock').waitFor()
    await settings(a.page)
    await a.page.getByRole('button', { name: 'Devices' }).click()
    await expect.poll(() => a.page.locator('dialog li').count()).toBe(2)
    await a.page.locator('dialog li').getByRole('button').click()
    await b.page.getByRole('heading', { name: 'Reminders that get louder' }).waitFor({ timeout: 15_000 })
    await expect.poll(() => a.page.locator('dialog li').count()).toBe(1)
    await Promise.all([a.context.close(), b.context.close()])
  })

  it('deletes an account for good', async ({ expect }) => {
    const { page, context } = await person(browser)
    const email = newEmail()
    await signUp(page, email)
    await settings(page)
    await page.getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Password', { exact: true }).fill('wrong-password-99')
    await page.getByRole('button', { name: 'Delete everything' }).click()
    await expect.poll(() => page.getByRole('alert').innerText()).toBe('That is not your current password.')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Delete everything' }).click()
    await page.getByRole('heading', { name: 'Reminders that get louder' }).waitFor()
    await closed(page)
    await logIn(page, email)
    await expect.poll(() => page.getByRole('alert').innerText()).toBe('That does not match an account.')
    await context.close()
  })

  it('refuses weak passwords before sending anything', async ({ expect }) => {
    const { page, context } = await person(browser)
    await context.unroute('https://api.pwnedpasswords.com/**')
    // SHA-1 of "password1234" starts with E6B6A
    await context.route('https://api.pwnedpasswords.com/**', (r) => r.fulfill({ status: 200, body: 'FBD6D76BB5D2041542D7D2E3FAC5BB05593:12345\r\n', headers: { 'Access-Control-Allow-Origin': '*' } }))
    await page.goto(`${BASE}/app`)
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByLabel('Email').fill('someone@example.com')
    const go = page.locator('form').getByRole('button', { name: 'Create account' })
    const sent: string[] = []
    page.on('request', (r) => r.url().includes('/api/auth/') && sent.push(r.url()))
    for (const [password, message] of [
      ['short', 'Use at least 10 characters.'],
      ['someone-2027', 'Leave your email name out of it.'],
      ['aaaaaaaaaaaa', 'Use more different characters.'],
      ['password1234', 'This password is in 12,345 known leaks. Pick another one.'],
    ] as const) {
      await page.getByLabel('Password', { exact: true }).fill(password)
      await go.click()
      await expect.poll(() => page.getByRole('alert').innerText()).toBe(message)
    }
    expect(sent).toEqual([])
    await context.close()
  })

  it('opens what was typed on the front page', async ({ expect }) => {
    const { page, context } = await person(browser, { width: 1280, height: 900 })
    await page.goto(BASE)
    await page.locator('#try').fill('Return the books in 3 days')
    await expect.poll(() => page.locator('.scene .week .yours').innerText()).toContain('Return the books')
    await page.getByRole('link', { name: 'Keep it in KAJ' }).click()
    await page.getByRole('button', { name: 'Try it without an account' }).click()
    await expect.poll(() => page.getByLabel('What to remember, and when').inputValue()).toBe('Return the books in 3 days')
    await page.keyboard.press('Enter')
    await expect.poll(() => band(page, 'week').innerText()).toContain('Return the books')
    await context.close()
  })
})
