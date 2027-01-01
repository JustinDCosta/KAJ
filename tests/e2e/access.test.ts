// Accessibility checks with axe on every screen, in light and dark mode
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest'
import type { Browser, Page } from 'playwright'
import { BASE, closed, launch, person } from './helpers'
import { LIFE } from './life'
import { seed } from './seed'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
let browser: Browser
beforeAll(async () => void (browser = await launch()))
afterAll(() => browser.close())

interface Found {
  id: string
  nodes: { target: string[]; any: { message: string }[] }[]
}

async function scan(page: Page, name: string, expect: ExpectStatic): Promise<void> {
  // Wait for animations, they change the contrast
  await page.waitForTimeout(450)
  const found = await page.evaluate(async () => {
    const w = window as unknown as { axe: { run(o: object): Promise<{ violations: Found[] }> } }
    return (await w.axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] })).violations
  })
  const list = found.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')} ${n.any[0]?.message ?? ''}`))
  expect.soft(list, name).toEqual([])
}

const at = new Date(2027, 0, 1, 18, 20)

describe.concurrent.each(['light', 'dark'])('%s', (theme) => {
  const dark = theme === 'dark'
  const start = async (o: { width?: number; height?: number } = {}) => {
    const p = await person(browser, { dark, at, bypassCSP: true, ...o })
    await p.context.addInitScript(axe)
    return p
  }

  it('home and writing', async ({ expect }) => {
    const { page, context } = await start()
    await seed(page, BASE, LIFE)
    await scan(page, 'home', expect)
    await page.getByRole('button', { name: 'Remind me to…' }).click()
    await page.getByLabel('What to remember, and when').fill('Gym 3 times a week at 7am')
    await scan(page, 'write, counted', expect)
    await page.getByLabel('What to remember, and when').fill('Rent between the 1st and 5th monthly #money')
    await scan(page, 'write, span', expect)
    await page.getByLabel('What to remember, and when').fill('Dentist')
    await scan(page, 'write, once', expect)
    await page.keyboard.press('Escape')
    await closed(page)
    await page.locator('.row .open', { hasText: 'Stretch' }).click()
    await scan(page, 'edit', expect)
    await page.getByRole('button', { name: 'Later' }).last().click()
    await scan(page, 'later', expect)
    await context.close()
  })

  it('pages', async ({ expect }) => {
    const { page, context } = await start({ width: 1280, height: 900 })
    await seed(page, BASE, LIFE)
    await scan(page, 'home, wide', expect)
    for (const name of ['Search', 'Done', 'Settings']) {
      await page.locator('.dock').getByRole('button', { name }).click()
      await scan(page, name, expect)
      if (name === 'Settings') {
        await page.getByRole('button', { name: /This browser/ }).click()
        await scan(page, 'ringing', expect)
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: 'Open source' }).click()
        await page.getByText(/Archivo[\s\S]+react-dom [\d.]+ \(MIT\)[\s\S]+Apache License/).waitFor()
        await scan(page, 'open source', expect)
        await page.keyboard.press('Escape')
      }
      await page.keyboard.press('Escape')
      await closed(page)
    }
    await context.close()
  })

  it('getting in, and the website', async ({ expect }) => {
    const { page, context } = await start()
    await page.goto(`${BASE}/app`)
    await scan(page, 'welcome', expect)
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.locator('form').getByRole('button', { name: 'Create account' }).waitFor()
    await page.getByLabel('Email').fill('nobody')
    await page.getByLabel('Password', { exact: true }).fill('something-long-22')
    await page.locator('form').getByRole('button', { name: 'Create account' }).click()
    await page.getByRole('alert').waitFor()
    await scan(page, 'sign up with an error', expect)
    for (const path of ['/', '/privacy', '/terms', '/delete-account', '/nowhere']) {
      await page.goto(BASE + path)
      await scan(page, path, expect)
    }
    await context.close()
  })
})
