// Light and dark mode, colours of the system bars
import { SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core'
import { isAndroid } from './native'
import { stack } from './nav'
import { signal } from './signal'
import { getState, onChange } from './store'

/** System setting. Android reports it separately, see phone.ts. */
const media = matchMedia('(prefers-color-scheme: dark)')
let night = media.matches
export function setNight(on: boolean): void {
  night = on
  paint()
}

function paint(): void {
  const { ready, prefs } = getState()
  // Use the last choice until the store is loaded
  const wish = ready ? prefs.theme : (localStorage.getItem('kaj.theme') ?? 'auto')
  const dark = wish === 'dark' || (wish === 'auto' && night)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  if (ready) localStorage.setItem('kaj.theme', prefs.theme)
  bars(dark)
}

/** Font scale of the phone. Browsers handle this on their own. */
export function setGrow(by: number): void {
  const root = document.documentElement
  root.style.setProperty('--grow', String(Math.min(2, Math.max(0.85, by))))
  root.toggleAttribute('data-grown', by >= 1.5)
}

/** In dark mode the front lights up when something is due */
const lit = signal(false)
export const setLit = lit.set

/** The system draws its icons on top of the page */
function bars(dark: boolean): void {
  const page = stack.get().findLast((e) => !e.closing)?.screen.name
  const ground = page === 'write' || page === 'key'
  const pop = page === 'later' || page === 'menu'
  const css = getComputedStyle(document.documentElement)
  const name = ground ? '--now' : page === 'done' ? '--week' : page === 'ringing' ? '--today' : page && !pop ? '--later' : '--sky'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', css.getPropertyValue(name).trim())
  if (!isAndroid) return
  const onDark = dark || ground
  const style = (isDark: boolean) => (isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light)
  void SystemBars.setStyle({ bar: SystemBarType.StatusBar, style: style(onDark) })
  void SystemBars.setStyle({ bar: SystemBarType.NavigationBar, style: style(page && !pop ? onDark : !(dark && lit.get())) })
}

export function startTheme(): void {
  paint()
  if (!isAndroid) media.addEventListener('change', () => setNight(media.matches))
  onChange(paint)
  const again = () => bars(document.documentElement.dataset.theme === 'dark')
  stack.watch(again)
  lit.watch(again)
}
