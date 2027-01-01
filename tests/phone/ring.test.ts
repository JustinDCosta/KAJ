// Notifications while the app is closed. The tests change the clock of the phone.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'playwright'
import { alarms, clock, close, crashes, notices, open, page as current, press, reset, resetClock, setClock, sh, swipeAway, until, visible } from './phone'

const MIN = 60_000
const today = (hour: number, minute = 0) => new Date(2027, 0, 4, hour, minute)
const next = () => alarms().filter((a) => a.kind === 'AlarmReceiver').map((a) => new Date(a.at))

async function guest(at = today(8)): Promise<Page> {
  reset()
  setClock(at)
  const page = await open()
  await page.getByRole('button', { name: 'Try it without an account' }).click()
  return page
}
async function add(page: Page, text: string, alert?: string): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('dialog'))
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill(text)
  if (alert) await page.getByText(alert, { exact: true }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('dialog'))
}
const home = (page: Page) => page.locator('.land').innerText()

beforeEach(() => resetClock())
afterEach(() => expect(crashes()).toEqual([]))
afterAll(async () => {
  resetClock()
  await close()
})

describe('with the app closed', () => {
  it('rings on time, and Done works without opening the app', async () => {
    const page = await guest()
    await add(page, 'Call mum at 9:30')
    await until('the alarm', () => next().length)
    expect(next()).toEqual([today(9, 30)])
    await swipeAway()
    setClock(today(9, 30))
    const [notice] = await until('the notification', () => notices().length && notices())
    expect(notice).toMatchObject({ channel: 'ring', title: 'Call mum', actions: ['Done', '1 hour', 'Tomorrow'] })

    await press('Done')
    await until('it to go away', () => !notices().length)
    expect(next()).toEqual([])
    expect(visible()).toBe(false)

    const again = await open()
    await again.getByText('1 done today').waitFor()
    expect(await home(again)).not.toContain('Call mum')
  })

  it('snoozes for an hour or until tomorrow', async () => {
    const page = await guest()
    await add(page, 'Water plants at 9:00')
    await until('the alarm', () => next().length)
    await swipeAway()
    setClock(today(9))
    await until('the notification', () => notices().length)
    await press('1 hour')
    await until('the new alarm', () => +next()[0]! > +today(9, 59) && +next()[0]! <= +today(10, 2))
    setClock(next()[0]!)
    const [late] = await until('the notification again', () => notices().length && notices())
    expect(late).toMatchObject({ title: 'Water plants', text: 'You asked for this later' })
    await press('Tomorrow')
    await until('tomorrow', () => +next()[0]! === +new Date(2027, 0, 5, 9))
    expect(await home(await open())).toMatch(/Water plants\s+tomorrow 9 am/)
  })

  it('keeps ringing until it is done', async () => {
    const page = await guest()
    await add(page, 'Oven off every day at 9:00', 'Keep ringing')
    await until('the alarm', () => next().length)
    await swipeAway()
    setClock(today(9))
    await until('the notification', () => notices()[0]?.channel === 'insist')
    for (let i = 1; i <= 2; i++) {
      const again = +next()[0]!
      expect(Math.round((again - clock()) / MIN)).toBe(10)
      setClock(again)
      await until('the next round', () => +next()[0]! > again)
    }
    await press('Done')
    await until('tomorrow', () => +next()[0]! === +new Date(2027, 0, 5, 9))
  })

  it('rings while the phone is asleep', async () => {
    const page = await guest()
    await add(page, 'Call mum at 9:30')
    await until('the alarm', () => next().length)
    await swipeAway()
    try {
      sh('dumpsys battery unplug')
      sh('input keyevent KEYCODE_SLEEP')
      sh('dumpsys deviceidle force-idle')
      expect(sh('dumpsys deviceidle get deep')).toBe('IDLE')
      setClock(+today(9, 30) - 5000)
      const ring = await until('the notification', () => notices()[0], 20_000)
      expect(ring.title).toBe('Call mum')
      expect(sh('dumpsys deviceidle get deep')).toBe('IDLE')
      expect(clock() - +today(9, 30)).toBeLessThan(5000)
    } finally {
      sh('dumpsys deviceidle unforce')
      sh('dumpsys battery reset')
      sh('input keyevent KEYCODE_WAKEUP')
      sh('wm dismiss-keyguard')
    }
  })

  it('keeps the clock time in another time zone', async () => {
    const page = await guest()
    await add(page, 'Pills every day at 9:00')
    await add(page, 'Tea every day at 10:00')
    await until('the alarm', () => +next()[0]! === +today(9))
    await swipeAway()
    // 08:00 in Paris is 12:30 in Kolkata, so both are already over there
    sh('cmd alarm set-timezone Asia/Kolkata')
    await until('both to be shown', () => notices().length === 2)
    // They come back in the evening, local time
    await until('the evening over there', () => +next()[0]! === Date.parse('2027-01-04T18:30+05:30'))
  })

  it('shows missed reminders once after the phone was off', async () => {
    const page = await guest()
    await add(page, 'Pills every day at 9:00')
    await add(page, 'Call mum at 9:30')
    await until('the alarm', () => next().length)
    await swipeAway()
    setClock(new Date(2027, 0, 6, 12))
    await until('both', () => notices().length === 2)
    expect(notices().map((n) => n.title).sort()).toEqual(['Call mum', 'Pills'])
  })

  it('opens the reminder when the notification is tapped', async () => {
    const page = await guest()
    await add(page, 'Call mum at 9:30')
    await until('the alarm', () => next().length)
    await swipeAway()
    setClock(today(9, 30))
    await until('the notification', () => notices().length)
    await press('Call mum')
    const again = await open()
    await expect.poll(() => again.getByLabel('What to remember, and when').inputValue(), { timeout: 15_000 }).toBe('Call mum')
    await until('it to go away', () => !notices().length)
  })
})

describe('the app', () => {
  it('follows a change of the time zone while it is open', async () => {
    const page = await guest()
    await add(page, 'Pills every day at 9:00')
    await until('the alarm', () => +next()[0]! === +today(9))
    // 08:00 in Paris is 02:00 in New York
    sh('cmd alarm set-timezone America/New_York')
    await until('nine over there', () => +next()[0]! === Date.parse('2027-01-04T09:00-05:00'))
    // New reminders use the new zone too
    await add(page, 'Tea every day at 8:00')
    await until('eight over there', () => +next()[0]! === Date.parse('2027-01-04T08:00-05:00'))
    expect(await home(page)).toMatch(/Tea\s+8 am/)
  })

  it('supports the back button, sharing and the app shortcut', async () => {
    let page = await guest()
    // Back closes pages first, then the app
    await page.getByRole('button', { name: 'Remind me to…' }).click()
    await page.getByLabel('What to remember, and when').waitFor()
    await until('the keyboard', () => sh('dumpsys input_method | grep -c "mInputShown=true" || true') !== '0')
    sh('input keyevent KEYCODE_BACK')
    await until('the keyboard to close', () => sh('dumpsys input_method | grep -c "mInputShown=true" || true') === '0')
    expect(await page.locator('dialog').count()).toBe(1)
    sh('input keyevent KEYCODE_BACK')
    await until('the page to close', async () => !(await page.locator('dialog').count()))
    sh('input keyevent KEYCODE_BACK')
    await until('the app to go', () => sh('dumpsys activity activities | grep ResumedActivity').includes('launcher'))

    // Share while the app isn't running
    await swipeAway()
    sh(`am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "Concert tickets on Friday at 20:00" com.aldrenstudios.kaj/.MainActivity`)
    page = await current()
    await expect.poll(() => page.getByLabel('What to remember, and when').inputValue()).toBe('Concert tickets on Friday at 20:00')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => home(page)).toMatch(/Concert tickets\s+Fri 8 pm/)

    // Shortcut while it's running
    sh('am start -a com.aldrenstudios.kaj.ADD com.aldrenstudios.kaj/.MainActivity')
    await page.getByLabel('What to remember, and when').waitFor()
    expect(await page.getByLabel('What to remember, and when').inputValue()).toBe('')
  })
})
