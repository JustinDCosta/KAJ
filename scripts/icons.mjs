/**
 * Draws all icons: the letter K filled with the landscape from the home screen. Needs Chrome.
 *
 *   node scripts/icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const GROUND = '#25160f'
const BANDS = ['#d0e1ea', '#b3d7ce', '#a5cf72', '#ffc145']

/** The letter in a 100 x 100 box */
const K = 'M4 2H35.5V43.5L65.5 2H100L60 51.500 102 98H66.500L35.500 60V98H4Z'.replaceAll('.500', '.5')
/** Heights of the bands at x = 0, 30, 65 and 100 */
const EDGES = [
  [24, 27.5, 17, 27],
  [47, 41, 54.5, 46],
  [73, 78, 66, 74],
]

const at = [-4, 30, 66, 106]
const line = (ys) => {
  let d = `M${at[0]} ${ys[0]}`
  for (let i = 0; i < 3; i++) {
    const mid = (at[i] + at[i + 1]) / 2
    d += `C${mid} ${ys[i]} ${mid} ${ys[i + 1]} ${at[i + 1]} ${ys[i + 1]}`
  }
  return d
}
const fill = (ys) => `${line(ys)}V104H-4Z`
/** A single band with a gap, for icons with one colour */
const between = (top, bottom, gap) => {
  const down = (ys, by) => ys.map((y) => y + by)
  const back = [...bottom].reverse().map((y) => y - gap / 2)
  let d = line(down(top, gap / 2))
  const xs = [...at].reverse()
  d += `L${xs[0]} ${back[0]}`
  for (let i = 0; i < 3; i++) {
    const mid = (xs[i] + xs[i + 1]) / 2
    d += `C${mid} ${back[i]} ${mid} ${back[i + 1]} ${xs[i + 1]} ${back[i + 1]}`
  }
  return `${d}Z`
}
const solid = (gap) => {
  const all = [[-9, -9, -9, -9], ...EDGES, [109, 109, 109, 109]]
  return all.slice(0, -1).map((top, i) => between(top, all[i + 1], gap))
}

/** `size` is how much of the image the letter fills */
function svg({ size, background, round = 0, mono = false }) {
  const s = size
  const move = `translate(${50 - (s * 53) / 100} ${50 - s / 2}) scale(${s / 100})`
  const inside = mono
    ? solid(7).map((d) => `<path fill="#fff" d="${d}"/>`).join('')
    : `<path fill="${BANDS[0]}" d="M-4-4H106V104H-4Z"/>${EDGES.map((e, i) => `<path fill="${BANDS[i + 1]}" d="${fill(e)}"/>`).join('')}`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><clipPath id="k"><path d="${K}"/></clipPath>${
    background ? `<rect width="100" height="100" rx="${round}" fill="${GROUND}"/>` : ''
  }<g transform="${move}"><g clip-path="url(#k)">${inside}</g></g></svg>\n`
}

const ICON = { size: 58, background: true, round: 23 }
const FULL = { size: 58, background: true }
const SAFE = { size: 46, background: true }
const MARK = { size: 88, mono: true }

mkdirSync('public', { recursive: true })
writeFileSync('public/icon.svg', svg(ICON))

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
async function png(path, px, picture) {
  await page.setViewportSize({ width: px, height: px })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${px}px;height:${px}px}</style>${svg(picture)}`)
  await page.screenshot({ path, omitBackground: true })
}
await png('public/icon-192.png', 192, ICON)
await png('public/icon-512.png', 512, ICON)
await png('public/icon-maskable.png', 512, SAFE)
await png('public/icon-180.png', 180, FULL)
await png('public/badge.png', 96, MARK)
mkdirSync('store', { recursive: true })
// Google Play rounds the corners
await png('store/icon-512.png', 512, FULL)
await browser.close()

// Android

const head = (px) =>
  `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${px}dp" android:height="${px}dp" android:viewportWidth="100" android:viewportHeight="100">`
const group = (size, body) => `
  <group android:scaleX="${size / 100}" android:scaleY="${size / 100}" android:translateX="${50 - (size * 53) / 100}" android:translateY="${50 - size / 2}">
    <clip-path android:pathData="${K}" />
${body}
  </group>
</vector>
`
const paths = (list) => list.map(([color, d]) => `    <path android:fillColor="${color}" android:pathData="${d}" />`).join('\n')

const res = 'android/app/src/main/res'
mkdirSync(`${res}/drawable`, { recursive: true })
mkdirSync(`${res}/mipmap-anydpi`, { recursive: true })
const colored = [[BANDS[0], 'M-4,-4H106V104H-4Z'], ...EDGES.map((e, i) => [BANDS[i + 1], fill(e)])]
writeFileSync(`${res}/drawable/ic_front.xml`, head(108) + group(43, paths(colored)))
writeFileSync(`${res}/drawable/ic_mono.xml`, head(108) + group(43, paths(solid(7).map((d) => ['#fff', d]))))
writeFileSync(`${res}/drawable/ic_ring.xml`, head(24) + group(84, paths(solid(8).map((d) => ['#fff', d]))))
writeFileSync(`${res}/drawable/ic_splash.xml`, head(288) + group(40, paths(colored)))
writeFileSync(
  `${res}/mipmap-anydpi/ic_launcher.xml`,
  `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ground" />
  <foreground android:drawable="@drawable/ic_front" />
  <monochrome android:drawable="@drawable/ic_mono" />
</adaptive-icon>
`,
)
console.log('Icons written')
