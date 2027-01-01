/**
 * Draws the link preview and the Google Play banner. Needs Chrome.
 *
 *   node scripts/pictures.mjs
 */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const font = readFileSync('node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2').toString('base64')

/** From far to near. Sizes are relative to the height. */
const HILLS = [
  { color: '#d0e1ea', ink: '#17303d', edge: [0.12, 0.155, 0.08, 0.13, 0.06, 0.12], text: 'Renew passport', due: 'by 30 April', size: 0.05, weight: 520, width: 92, base: 0.222 },
  { color: '#b3d7ce', ink: '#10352f', edge: [0.27, 0.235, 0.275, 0.24, 0.285, 0.225], text: 'Haircut', due: 'some time this month', size: 0.066, weight: 570, width: 95, base: 0.358 },
  { color: '#a5cf72', ink: '#1c3104', edge: [0.395, 0.415, 0.37, 0.42, 0.385, 0.425], text: 'Gym', due: '1 of 3 this week', size: 0.09, weight: 630, width: 98, base: 0.52 },
  { color: '#ffc145', ink: '#2b1a00', edge: [0.575, 0.555, 0.585, 0.54, 0.58, 0.56], text: 'Call Nadia back', due: '8:30 pm', size: 0.125, weight: 700, width: 103, base: 0.71 },
  { color: '#25160f', ink: '#ffefd8', edge: [0.785, 0.765, 0.78, 0.795, 0.77, 0.785], text: 'Take the bins out', due: '', size: 0.172, weight: 760, width: 107, base: 0.935 },
]
function hill(ys, w, h) {
  const step = w / (ys.length - 1)
  let d = `M0 ${h}L0 ${ys[0] * h}`
  for (let i = 1; i < ys.length; i++) {
    const mid = (i - 0.5) * step
    d += `C${mid} ${ys[i - 1] * h} ${mid} ${ys[i] * h} ${i * step} ${ys[i] * h}`
  }
  return `${d}L${w} ${h}Z`
}

const picture = (w, h) => `<!doctype html><style>
@font-face { font-family: A; src: url(data:font/woff2;base64,${font}); font-weight: 100 900; font-stretch: 62% 125%; }
* { margin: 0 }
svg { display: block; background: #e4eef4; font-family: A }
</style>
<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${HILLS.map(
  (b) => `<path fill="${b.color}" d="${hill(b.edge, w, h)}"/>
<g fill="${b.ink}"><text x="${w * 0.055}" y="${b.base * h}" style="font-size:${b.size * h}px;font-weight:${b.weight};font-stretch:${b.width}%;letter-spacing:${-b.size * 0.18}em">${b.text}</text>
<text x="${w * 0.945}" y="${b.base * h}" text-anchor="end" opacity="0.84" style="font-size:${(0.036 + b.size * 0.12) * h}px;font-weight:540">${b.due}</text></g>`,
).join('')}</svg>`

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
async function draw(path, w, h) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(picture(w, h))
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path })
}
await draw('public/share.png', 1200, 630)
await draw('store/feature-1024x500.png', 1024, 500)
await browser.close()
console.log('Pictures written')
