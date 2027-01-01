// Sync between the phone and a browser while the app is closed
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { alarms, close, crashes, forget, notices, open, press, reset, resetClock, SERVER, setClock, swipeAway, until, visible } from './phone'

const EMAIL = `phone-${Date.now().toString(36)}@example.com`
const PASSWORD = `quiet-harbour-${Date.now().toString(36)}`
const next = () => alarms().filter((a) => a.kind === 'AlarmReceiver').map((a) => a.at)
const list = (page: Page) => page.locator('.land').innerText()

let browser: Browser
let web: Page
beforeAll(async () => {
  browser = await chromium.launch({ channel: 'chrome' })
  web = await browser.newPage()
})
afterEach(() => expect(crashes()).toEqual([]))
afterAll(async () => {
  resetClock()
  await browser.close()
  await close()
})

async function add(page: Page, text: string): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('dialog'))
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill(text)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('dialog'))
}

it('signs up on the phone and logs in on the web', async () => {
  resetClock()
  reset()
  const phone = await open()
  await phone.getByRole('button', { name: 'Create account' }).click()
  await phone.getByLabel('Email').fill(EMAIL)
  await phone.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await phone.locator('form').getByRole('button', { name: 'Create account' }).click()
  await phone.getByRole('button', { name: 'I wrote it down' }).click({ timeout: 20_000 })
  await add(phone, 'Call mum in 45 minutes')

  await web.goto(`${SERVER}/app`)
  await web.getByRole('button', { name: 'Log in' }).click()
  await web.getByLabel('Email').fill(EMAIL)
  await web.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await web.locator('form').getByRole('button', { name: 'Log in' }).click()
  await expect.poll(() => list(web), { timeout: 20_000 }).toContain('Call mum')
})

it('syncs Done from the notification to the web', async () => {
  await until('the alarm', () => next().length)
  await swipeAway()
  setClock(next()[0]!)
  await until('the notification', () => notices().length)
  await press('Done')
  await expect.poll(() => list(web), { timeout: 20_000 }).not.toContain('Call mum')
  expect(visible()).toBe(false)
  resetClock()
})

it('gets changes from the web while the app is closed', async () => {
  await add(web, 'Parcel every day at 23:58')
  const got = await until('the alarm', () => next()[0], 45_000)
  expect(new Date(got).toTimeString().slice(0, 5)).toBe('23:58')
  expect(visible()).toBe(false)

  // It rings on the phone and is finished in the browser. Then the notification has to go away.
  setClock(got)
  await until('the notification', () => notices().length)
  resetClock()
  await web.getByRole('button', { name: 'Done with Parcel' }).click()
  await until('it to go away', () => !notices().length, 45_000)
})

it('is still logged in on a new phone', async () => {
  let phone = await open()
  await until('the key to be left with Android', () => phone.evaluate(() => localStorage.getItem('kaj.restore')))
  await swipeAway()
  // Like on a new phone: only the key from Android is there, no data
  forget()
  phone = await open()
  await phone.getByText('Parcel').first().waitFor({ timeout: 20_000 })
  expect(await phone.locator('.welcome').count()).toBe(0)
})

it('stops ringing when it is logged out from another device', async () => {
  await web.locator('.dock').getByRole('button', { name: 'Settings' }).click()
  await web.getByRole('button', { name: /Devices/ }).click()
  const devices = web.getByRole('dialog', { name: 'Devices' })
  await devices.getByText('This device').waitFor()
  // The sessions from before and after the move
  for (const left of [1, 0]) {
    await devices.getByRole('button', { name: /^Log out/ }).first().click()
    await expect.poll(() => devices.getByRole('button', { name: /^Log out/ }).count()).toBe(left)
  }
  await until('no more alarms', () => !next().length, 45_000)
  const phone = await open()
  await phone.getByRole('button', { name: 'Log in' }).waitFor()
})
