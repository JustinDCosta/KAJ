// Permissions, app lock, export, Quick Settings tile
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { APP, close, confirm, crashes, open, reset, resetClock, sh, sleep, swipeAway, tap, until } from './phone'

const PIN = '4711'
let page: Page
beforeAll(() => resetClock())
afterEach(() => expect(crashes()).toEqual([]))
afterAll(async () => {
  sh(`locksettings clear --old ${PIN} || true`)
  sh(`cmd statusbar remove-tile ${APP}/.AddTile`)
  sh('cmd statusbar collapse')
  await close()
})

const write = async (text: string) => {
  await page.waitForFunction(() => !document.querySelector('dialog'))
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill(text)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
}
const granted = (permission: string) => sh(`dumpsys package ${APP} | grep "${permission}: granted=true" || true`) !== ''

it('asks to ring when the first reminder is written, and says when it may be late', async () => {
  reset({ granted: false })
  page = await open()
  await page.getByRole('button', { name: 'Try it without an account' }).click()
  expect(await page.getByText('This phone may ring late.').count()).toBe(0)
  await write('Call mum at 23:30')
  await tap('Allow')
  await until('the permission', () => granted('POST_NOTIFICATIONS'))

  await page.getByText('This phone may ring late.').click()
  await page.getByRole('button', { name: /Alarms on the minute/ }).click()
  await until('the page in Settings', () => sh('dumpsys activity activities | grep ResumedActivity').includes('com.android.settings'))
  sh(`cmd appops set ${APP} SCHEDULE_EXACT_ALARM allow`)
  sh('input keyevent KEYCODE_BACK')
  await expect.poll(() => page.getByRole('button', { name: /Alarms on the minute/ }).innerText(), { timeout: 10_000 }).toContain('Allowed')
  await page.evaluate(() => history.back())
  await expect.poll(() => page.getByText('This phone may ring late.').count()).toBe(0)
})

it('saves everything into a file', async () => {
  await page.locator('.dock').getByRole('button').last().click()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: /Save a copy/ }).click()
  await tap('SAVE')
  const name = `kaj-${new Date().toISOString().slice(0, 10)}.json`
  const text = await until('the file', () => sh(`cat /sdcard/Download/${name} 2>/dev/null || true`))
  expect(JSON.parse(text)).toMatchObject({ app: 'KAJ', reminders: [{ title: 'Call mum' }] })
  sh(`rm /sdcard/Download/${name}`)
})

it('stays shut until the phone is satisfied', async () => {
  sh(`locksettings set-pin ${PIN}`)
  await swipeAway()
  page = await open()
  await page.locator('.dock').getByRole('button').last().click()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: /Lock KAJ/ }).click()
  await confirm(PIN)
  await expect.poll(() => page.getByRole('switch', { name: /Lock KAJ/ }).getAttribute('aria-checked'), { timeout: 10_000 }).toBe('true')

  await swipeAway()
  page = await open()
  await page.getByRole('button', { name: 'Unlock' }).waitFor()
  expect(await page.locator('body').innerText()).not.toContain('Call mum')
  await confirm(PIN)
  await page.getByText('Call mum').first().waitFor()
})

it('can be reached from Quick Settings', async () => {
  sh(`cmd statusbar add-tile ${APP}/.AddTile`)
  // Tiles only react while the panel is open
  sh('cmd statusbar expand-settings')
  await sleep(1500)
  sh(`cmd statusbar click-tile ${APP}/.AddTile`)
  await page.getByLabel('What to remember, and when').waitFor()
})
