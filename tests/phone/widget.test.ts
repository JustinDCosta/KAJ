// Home screen widget
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { APP, close, crashes, open, reset, resetClock, sh, sleep, swipeAway, tap, until } from './phone'

let page: Page
beforeAll(async () => {
  resetClock()
  reset()
  page = await open()
  await page.getByRole('button', { name: 'Try it without an account' }).click()
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill('Water the plants today')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByText('Water the plants').first().waitFor()
})
afterAll(async () => {
  expect(crashes()).toEqual([])
  await close()
})

const pinned = () => sh('dumpsys appwidget').split(/^Hosts:/m)[0]!.split(/^Widgets:/m)[1]?.includes(APP) ?? false
const screen = () => sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml')

/** Swipes through the home screen pages */
async function findWidget(): Promise<void> {
  sh('input keyevent KEYCODE_HOME')
  sh('input keyevent KEYCODE_HOME')
  await sleep(1200)
  for (let i = 0; i < 4; i++) {
    if (screen().includes('Remind me to…')) return
    sh('input swipe 1000 1200 100 1200 120')
    await sleep(900)
  }
  throw new Error('The widget is not on the home screen')
}

it('can be added from the settings', async () => {
  if (!pinned()) {
    await page.locator('.dock').getByRole('button').last().click()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: /Add the widget/ }).click()
    await tap('Add to home screen')
  }
  await until('the widget', pinned)
  await findWidget()
})

it('ticks off without opening the app', async () => {
  await swipeAway()
  await findWidget()
  await tap('Done with Water the plants')
  await until('the row to go', () => !screen().includes('Done with Water the plants'))
  page = await open()
  await page.getByText('1 done today').waitFor()
})

it('opens where you tapped', async () => {
  await findWidget()
  await tap('Remind me to…')
  await page.getByLabel('What to remember, and when').waitFor()
})
