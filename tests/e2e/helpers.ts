import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'

export const BASE = process.env.KAJ_URL ?? 'http://localhost:8787'
export const launch = (): Promise<Browser> => chromium.launch({ channel: 'chrome' })

interface Options {
  touch?: boolean
  width?: number
  height?: number
  dark?: boolean
  at?: Date
  bypassCSP?: boolean
}

export const problems: string[] = []

/** New browser context with its own IP address, so tests don't share rate limits */
export async function person(browser: Browser, o: Options = {}): Promise<{ page: Page; context: BrowserContext }> {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join('.')}`
  const context = await browser.newContext({
    viewport: { width: o.width ?? 412, height: o.height ?? 892 },
    hasTouch: o.touch ?? false,
    colorScheme: o.dark ? 'dark' : 'light',
    locale: 'en-GB',
    bypassCSP: o.bypassCSP ?? false,
    extraHTTPHeaders: { 'CF-Connecting-IP': ip },
  })
  // Don't use the real leak service in tests
  await context.route('https://api.pwnedpasswords.com/**', (r) => r.fulfill({ status: 200, body: '0000000000000000000000000000000000A:0\r\n', headers: { 'Access-Control-Allow-Origin': '*' } }))
  const page = await context.newPage()
  page.on('pageerror', (e) => problems.push(`page: ${e.message}`))
  page.on('console', (m) => {
    // Failed logins are expected here, and test browsers can't subscribe to push
    if (m.type() === 'error' && !/status of (401|403|409|429)|ERR_INTERNET_DISCONNECTED|Push API in incognito/.test(m.text())) problems.push(`console: ${m.text()} ${m.location().url}`)
  })
  if (o.at) {
    await page.clock.install({ time: o.at })
    await page.clock.resume()
  }
  return { page, context }
}

export async function guest(page: Page): Promise<void> {
  await page.goto(`${BASE}/app`)
  await page.getByRole('button', { name: 'Try it without an account' }).click()
  await page.locator('.dock').waitFor()
}

/** Waits until all pages are closed */
export const closed = (page: Page) => page.waitForFunction(() => !document.querySelector('dialog'))

/** Creates a reminder through the interface */
export async function add(page: Page, text: string): Promise<void> {
  await closed(page)
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill(text)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await closed(page)
}

export const band = (page: Page, name: string) => page.locator(`.band.${name}`)
export const row = (page: Page, title: string) => page.locator('.slot:not(.leaving) .row', { hasText: title })

export const PASSWORD = 'plum-harbour-41-violet'
export const newEmail = () => `test-${Math.random().toString(36).slice(2, 10)}@example.com`

/** Returns the recovery key */
export async function signUp(page: Page, email: string, password = PASSWORD): Promise<string> {
  await page.goto(`${BASE}/app`)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.locator('form').getByRole('button', { name: 'Create account' }).click()
  const key = await page.locator('.keybox').innerText()
  await page.getByRole('button', { name: 'I wrote it down' }).click()
  await page.locator('.dock').waitFor()
  await closed(page)
  return key
}

export async function logIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto(`${BASE}/app`)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.locator('form').getByRole('button', { name: 'Log in' }).click()
}

export async function settings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.locator('dialog.pop').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor()
}
