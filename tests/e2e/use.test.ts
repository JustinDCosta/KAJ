// Creating, finishing, moving and searching reminders without an account
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Browser, Page } from 'playwright'
import { add, band, BASE, closed, guest, launch, person, problems, row } from './helpers'

let browser: Browser
beforeAll(async () => void (browser = await launch()))
afterAll(async () => {
  await browser.close()
  expect(problems).toEqual([])
})

/** Friday evening */
const at = new Date(2027, 0, 1, 18, 20)

async function touchPath(page: Page, points: { x: number; y: number }[], hold = 0): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
  await send('touchStart', points[0])
  if (hold) await page.waitForTimeout(hold)
  for (const p of points.slice(1)) {
    await send('touchMove', p)
    await page.waitForTimeout(16)
  }
  await send('touchEnd')
  await cdp.detach()
}
const centre = async (page: Page, title: string) => {
  const b = (await row(page, title).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const steps = (a: { x: number; y: number }, b: { x: number; y: number }, n = 10) =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))

describe.concurrent('without an account', () => {
  it('puts new reminders into the right band', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await add(page, 'Call Nadia at 20:30')
    await add(page, 'Dentist tuesday 15:00')
    await add(page, 'Haircut this month')
    await add(page, 'Renew passport by 30 april')
    await expect.poll(() => band(page, 'today').innerText()).toContain('Call Nadia\n20:30')
    await expect.poll(() => band(page, 'week').innerText()).toContain('Dentist\nTue 15:00')
    await expect.poll(() => band(page, 'month').innerText()).toContain('Haircut\nby 31 Jan')
    await expect.poll(() => band(page, 'later').innerText()).toContain('Renew passport\nby 30 Apr')
    expect(await band(page, 'now').innerText()).toContain('Next is Call Nadia, 20:30.')
    // Still there after closing the browser
    await page.reload()
    await row(page, 'Renew passport').waitFor()
    await context.close()
  })

  it('finishes a reminder and undoes it', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await add(page, 'Stretch every day')
    await page.getByRole('button', { name: 'Done with Stretch' }).click()
    await expect.poll(() => band(page, 'week').innerText()).toContain('Stretch\ntomorrow')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => band(page, 'today').innerText()).toContain('Stretch\nany time')
    await context.close()
  })

  it('moves a reminder to the front when it is due', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await add(page, 'Take the bins out at 18:30')
    expect(await page.locator('.home').getAttribute('class')).not.toContain('lit')
    await page.clock.fastForward('10:30')
    await expect.poll(() => page.locator('.big .title').innerText()).toBe('Take the bins out')
    expect(await page.locator('.home').getAttribute('class')).toContain('lit')
    // Later, in an hour
    await page.locator('.big').getByRole('button', { name: 'Later' }).click()
    await page.getByRole('button', { name: /In an hour/ }).click()
    await expect.poll(() => band(page, 'today').innerText()).toContain('Take the bins out\n19:30')
    await context.close()
  })

  it('swipes right to finish and left to postpone', async ({ expect }) => {
    const { page, context } = await person(browser, { at, touch: true })
    await guest(page)
    await add(page, 'Water the ferns today')
    await add(page, 'Post the letter today')
    const a = await centre(page, 'Water the ferns')
    await touchPath(page, steps(a, { x: a.x + 190, y: a.y }))
    await expect.poll(() => row(page, 'Water the ferns').count()).toBe(0)
    const b = await centre(page, 'Post the letter')
    await touchPath(page, steps(b, { x: b.x - 190, y: b.y }))
    await page.getByRole('heading', { name: 'Post the letter' }).waitFor()
    await page.getByRole('button', { name: /^Tomorrow/ }).click()
    await expect.poll(() => band(page, 'week').innerText()).toContain('Post the letter\ntomorrow 09:00')
    // A short swipe does nothing
    const c = await centre(page, 'Post the letter')
    await touchPath(page, steps(c, { x: c.x + 50, y: c.y }))
    await page.waitForTimeout(200)
    expect(await row(page, 'Post the letter').count()).toBe(1)
    expect(await page.locator('dialog').count()).toBe(0)
    await context.close()
  })

  it('moves a reminder to another day by dragging', async ({ expect }) => {
    const { page, context } = await person(browser, { at, touch: true })
    await guest(page)
    await add(page, 'Fix the bike today')
    await closed(page)
    const from = await centre(page, 'Fix the bike')
    const week = (await band(page, 'week').boundingBox())!
    // The fourth of the six days after Friday is Tuesday
    await touchPath(page, steps(from, { x: 412 * (3.5 / 6), y: week.y + 30 }, 16), 520)
    await expect.poll(() => band(page, 'week').innerText()).toContain('Fix the bike\nTue')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => band(page, 'today').innerText()).toContain('Fix the bike')
    await context.close()
  })

  it('still scrolls with a finger', async ({ expect }) => {
    const { page, context } = await person(browser, { at, touch: true, height: 500 })
    await guest(page)
    for (const n of [1, 2, 3, 4, 5, 6]) await add(page, `Thing ${n} this month`)
    const p = await centre(page, 'Thing 6')
    expect(p.y).toBeGreaterThan(0)
    const before = await page.locator('.land').evaluate((e) => e.scrollTop)
    await touchPath(page, steps(p, { x: p.x, y: p.y + 180 }))
    await expect.poll(() => page.locator('.land').evaluate((e) => e.scrollTop)).toBeLessThan(before - 60)
    expect(await page.locator('.float').count()).toBe(0)
    await context.close()
  })

  it('drags with a mouse', async ({ expect }) => {
    const { page, context } = await person(browser, { at, width: 1280, height: 900 })
    await guest(page)
    await add(page, 'Sort the photos today')
    const from = await centre(page, 'Sort the photos')
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 20, from.y - 30, { steps: 4 })
    // Empty bands get larger while dragging
    await page.waitForTimeout(100)
    const later = (await band(page, 'later').boundingBox())!
    await page.mouse.move(640, later.y + 20, { steps: 12 })
    await page.mouse.up()
    await expect.poll(() => band(page, 'later').innerText()).toContain('Sort the photos\nno date')
    expect(await page.locator('dialog').count()).toBe(0)
    await context.close()
  })

  it('edits a schedule with the controls', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await add(page, 'Physio mon wed fri 7am')
    await row(page, 'Physio').locator('.open').click()
    await expect.poll(() => page.locator('.reading').innerText()).toContain('Every Monday, Wednesday and Friday at 07:00. Next nudge Monday at 07:00.')
    await page.getByRole('button', { name: 'Tuesday' }).click()
    await page.getByRole('button', { name: 'Friday' }).click()
    await page.getByRole('radio', { name: 'Keep ringing' }).click()
    await expect.poll(() => page.locator('.reading').innerText()).toContain('Every Monday, Tuesday and Wednesday at 07:00.')
    await page.getByRole('radio', { name: 'Month', exact: true }).click()
    await page.getByRole('radio', { name: 'Between' }).click()
    await page.getByRole('button', { name: 'The 10th' }).click()
    await page.getByRole('button', { name: 'The 14th' }).click()
    await expect.poll(() => page.locator('.reading').innerText()).toContain('Any day from the 10th to the 14th, each month, nudging at 07:00.')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => band(page, 'month').innerText()).toContain('Physio\nby 14 Jan')
    await context.close()
  })

  it('can keep a date as part of the title', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await page.getByRole('button', { name: 'Remind me to…' }).click()
    await page.getByLabel('What to remember, and when').fill('Watch Friday Night Lights')
    await page.getByRole('button', { name: 'Keep it as words' }).click()
    await expect.poll(() => page.locator('.ghost mark').count()).toBe(0)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await row(page, 'Watch Friday Night Lights').locator('.open').click()
    // The name must not be read as a date when it's opened again
    await expect.poll(() => page.getByLabel('What to remember, and when').inputValue()).toBe('Watch Friday Night Lights')
    expect(await page.locator('.ghost mark').count()).toBe(0)
    await context.close()
  })

  it('closes the editor with the back button and keeps the draft', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await page.getByRole('button', { name: 'Remind me to…' }).click()
    await page.getByLabel('What to remember, and when').fill('Half a thought tomorrow')
    await page.goBack()
    await closed(page)
    await page.getByRole('button', { name: 'Keep writing' }).click()
    await expect.poll(() => page.getByLabel('What to remember, and when').inputValue()).toBe('Half a thought tomorrow')
    await page.keyboard.press('Escape')
    await closed(page)
    expect(page.url()).toBe(`${BASE}/app`)
    await context.close()
  })

  it('searches, shows the history, pauses and deletes', async ({ expect }) => {
    const { page, context } = await person(browser, { at })
    await guest(page)
    await add(page, 'Gym 3 times a week #health')
    await add(page, 'Pay rent between the 1st and 5th monthly #money')
    expect(await row(page, 'Gym').innerText()).toBe('Gym\nonce by Sun')
    await page.getByRole('button', { name: 'Done with Gym' }).click()
    // Created on a Friday, so this week only needs one. After that it's three again.
    await expect.poll(() => row(page, 'Gym').innerText()).toBe('Gym\n0 of 3')
    await page.getByRole('button', { name: 'Menu' }).click()
    await page.locator('dialog.pop').getByRole('button', { name: 'Search' }).click()
    await page.getByRole('button', { name: 'money' }).click()
    await expect.poll(() => page.locator('dialog li').count()).toBe(1)
    await page.locator('dialog li button').click()
    await page.getByRole('switch', { name: /Pause/ }).click()
    await page.goBack()
    await page.goBack()
    await expect.poll(() => band(page, 'later').innerText()).toContain('Pay rent\npaused')
    await page.getByRole('button', { name: '1 done today' }).click()
    await expect.poll(() => page.locator('dialog .group').innerText()).toContain('Gym')
    await page.goBack()
    await row(page, 'Gym').locator('.open').click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Delete' }).click()
    await expect.poll(() => row(page, 'Gym').count()).toBe(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => row(page, 'Gym').innerText()).toBe('Gym\n0 of 3')
    await context.close()
  })

  it('works with the keyboard only', async ({ expect }) => {
    const { page, context } = await person(browser, { at, width: 1280, height: 900 })
    await guest(page)
    await page.keyboard.press('n')
    await page.keyboard.type('Read for an hour tomorrow')
    await page.keyboard.press('Enter')
    await row(page, 'Read for an hour').waitFor()
    await page.keyboard.press('/')
    await page.keyboard.type('read')
    await expect.poll(() => page.locator('dialog li').count()).toBe(1)
    await page.keyboard.press('Escape')
    await context.close()
  })
})
