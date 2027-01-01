/**
 * Takes the screenshots for Google Play. Needs an emulator with the debug build and KAJ's widget on the second
 * page of the home screen (the phone tests put it there). Deletes the app's data.
 *
 *   node scripts/shots.ts
 */
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { chromium } from 'playwright'
import { close, hushOthers, notices, open, picture, reset, resetClock, setClock, sh, sleep, until } from '../tests/phone/phone.ts'
import { LIFE } from '../tests/e2e/life.ts'
import { fill } from '../tests/e2e/seed.ts'

const RAW = 'store/raw'
/** Only a few, so that all bands fit on the screen */
const SOME = LIFE.filter((r) => /bins|Nadia|Gym|rent|Haircut|passport/.test(r.title))
mkdirSync(RAW, { recursive: true })
const shot = (name: string) => picture(`${RAW}/${name}.png`)

/** Clean status bar with Android's demo mode */
const demo = (...args: string[]) => sh(`am broadcast -a com.android.systemui.demo -e command ${args.join(' ')}`)
function tidyBar(clock = '1820'): void {
  sh('settings put global sysui_demo_allowed 1')
  // Entering it twice shows all icons twice
  demo('exit')
  demo('enter')
  demo('clock', `-e hhmm ${clock}`)
  demo('battery', '-e level 100', '-e plugged false')
  demo('network', '-e wifi show', '-e level 4', '-e fully true')
  demo('network', '-e mobile hide')
  demo('notifications', '-e visible false')
}

// Phone

sh('cmd uimode night no')
// Black background instead of the wallpaper
sh('cmd wallpaper set-dim-amount 1')
reset()
setClock(new Date(2027, 0, 1, 17, 59, 30))
let page = await open()
await fill(page, LIFE)
await sleep(1000)
// "Take the bins out" is due at six. The notification is on screen for a few seconds.
sh('input keyevent KEYCODE_HOME')
await sleep(1000)
sh('input keyevent KEYCODE_HOME')
hushOthers()
tidyBar('1800')
setClock(new Date(2027, 0, 1, 18, 0, 2))
await until('the notification', () => notices().length)
await sleep(2200)
shot('notice')
await sleep(6000)

setClock(new Date(2027, 0, 1, 18, 20))
tidyBar()
await sleep(1500)
sh('input swipe 1000 1200 100 1200 120')
await sleep(1500)
shot('widget')
reset()
page = await open()
await fill(page, SOME)
await sleep(1500)
shot('home')
const write = async (text: string, name: string) => {
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill(text)
  // Wait for the keyboard
  await page.waitForFunction(() => innerHeight < screen.height * 0.75)
  await sleep(900)
  shot(name)
  await page.getByLabel('What to remember, and when').fill('')
  await page.evaluate(() => history.back())
  await sleep(900)
}
await write('Call mum on Sunday at 6pm', 'write')
await page.getByRole('button', { name: 'Remind me to…' }).click()
await page.getByLabel('What to remember, and when').fill('Send invoices between the 1st and 5th every month')
await sleep(900)
sh('input keyevent KEYCODE_BACK')
await sleep(1200)
shot('window')
await page.getByLabel('What to remember, and when').fill('')
await page.evaluate(() => history.back())
await sleep(900)
sh('cmd uimode night yes')
await sleep(1500)
shot('night')
sh('cmd uimode night no')

// Foldable

// Size of a Pixel Fold
sh('wm size 1840x2208')
sh('wm density 370')
await sleep(4000)
tidyBar()
await sleep(800)
shot('large-home')
await page.getByText('Gym').first().click()
await sleep(1200)
shot('large-edit')
await page.evaluate(() => history.back())
await sleep(900)
await write('Call mum on Sunday at 6pm', 'large-write')
sh('wm size reset')
sh('wm density reset')
sh('cmd wallpaper set-dim-amount 0')
demo('exit')
resetClock()
await close()

// Captions

const font = readFileSync('node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2').toString('base64')
const browser = await chromium.launch({ channel: 'chrome' })
const sheet = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
// Google Play allows 2:1 at most, so the phone is either smaller or cut off at the bottom
const WORDS = [
  ['home', 'whole', "The sooner it's due, the bigger it gets", '#25160f', '#ffefd8'],
  ['write', 'top', "Type it like you'd say it", '#ffc145', '#2b1a00'],
  ['window', 'top', 'No exact time? Pick a few days', '#a5cf72', '#1c3104'],
  ['notice', 'top', 'Tick it off from the notification', '#b3d7ce', '#10352f'],
  ['widget', 'top', 'A widget for your home screen', '#d0e1ea', '#17303d'],
  ['night', 'whole', 'Dark mode', '#101a23', '#d3e3ee'],
] as const
for (const [i, [name, part, words, ground, ink]] of WORDS.entries()) {
  const src = `data:image/png;base64,${readFileSync(`${RAW}/${name}.png`).toString('base64')}`
  await sheet.setContent(`<!doctype html><style>
    @font-face { font-family: A; src: url(data:font/woff2;base64,${font}); font-weight: 100 900; font-stretch: 62% 125%; }
    * { margin: 0; box-sizing: border-box }
    body { width: 1080px; height: 1920px; overflow: hidden; background: ${ground}; color: ${ink}; font-family: A }
    h1 { height: 356px; padding: 0 90px; display: flex; align-items: center; font-size: 92px; line-height: 1; font-weight: 750; font-stretch: 105%; letter-spacing: -0.03em; text-wrap: balance }
    img { display: block; ${part === 'whole' ? 'height: 1490px' : 'width: 900px'}; margin: 0 auto; border-radius: 72px; box-shadow: 0 0 0 10px ${ink} }
  </style><h1>${words}</h1><img src="${src}">`)
  await sheet.evaluate(() => Promise.all([document.fonts.ready, document.images[0]!.decode()]))
  await sheet.screenshot({ path: `store/phone-${i + 1}.png` })
}
await sheet.setViewportSize({ width: 1840, height: 2208 })
for (const [i, name] of ['large-home', 'large-write', 'large-edit'].entries()) {
  await sheet.setContent(`<style>*{margin:0}img{display:block}</style><img src="data:image/png;base64,${readFileSync(`${RAW}/${name}.png`).toString('base64')}">`)
  await sheet.evaluate(() => document.images[0]!.decode())
  await sheet.screenshot({ path: `store/large-${i + 1}.png` })
}
await browser.close()
if (!process.argv.includes('--keep')) rmSync(RAW, { recursive: true })
console.log('Pictures are in store/')
