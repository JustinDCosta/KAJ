// Controls the app on an emulator with adb. Needs a debug build and the local server.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _android, type AndroidDevice, type Page } from 'playwright'

export const APP = 'com.aldrenstudios.kaj'
export const SERVER = 'http://localhost:8787'

const ADB = process.env.ANDROID_HOME ? `${process.env.ANDROID_HOME}/platform-tools/adb` : 'adb'
export const adb = (...args: string[]): string => execFileSync(ADB, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
export const sh = (command: string): string => adb('shell', command).replaceAll('\r', '').trim()
export const picture = (path: string): void => {
  const png = execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 })
  writeFileSync(path, png)
}
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function until<T>(what: string, look: () => T | Promise<T>, ms = 15_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms
  for (;;) {
    const got = await look()
    if (got) return got as NonNullable<T>
    if (Date.now() > end) throw new Error(`Waited ${ms / 1000} s in vain for ${what}`)
    await sleep(250)
  }
}

let device: AndroidDevice | undefined
export async function open(): Promise<Page> {
  device ??= (await _android.devices())[0]
  if (!device) throw new Error('No phone is connected')
  adb('reverse', 'tcp:8787', 'tcp:8787')
  await until('KAJ to start', () => {
    // Same intent as the home screen
    sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`)
    // Right after `pm clear` Android sometimes kills the new process too
    return sh(`pidof ${APP} || true`)
  }, 40_000)
  return page()
}
/** The current web view, not one from before the app was closed */
export async function page(): Promise<Page> {
  const view = await until('the web view', () => {
    const pid = Number(sh(`pidof ${APP} || true`))
    return pid && device!.webViews().find((v) => v.pid() === pid)
  })
  return view.page()
}
/** Crashes since the last reset */
export const crashes = (): string[] => sh('logcat -b crash -d').split('\n').filter((l, i, all) => all.some((x, j) => Math.abs(i - j) < 12 && x.includes(`Process: ${APP}`)))

export const close = async (): Promise<void> => {
  await device?.close()
  device = undefined
}

/** The keypad ignores taps while it slides in, so this can take several tries */
async function type(pin: string): Promise<void> {
  // Clear what's left from the last try
  sh('input keyevent KEYCODE_DEL KEYCODE_DEL KEYCODE_DEL KEYCODE_DEL')
  for (const digit of pin) sh(`input keyevent KEYCODE_${digit}`)
  sh('input keyevent KEYCODE_ENTER')
  await sleep(1500)
}

const isLocked = (): boolean => /\bshowing=true/.test(sh('dumpsys window policy'))
/** Unlocks the phone */
export const unlock = (pin = ''): Promise<true> =>
  until('the phone to unlock', async () => {
    if (!isLocked()) return true
    sh('input keyevent KEYCODE_WAKEUP')
    sh('wm dismiss-keyguard')
    await sleep(1500)
    if (pin && isLocked()) await type(pin)
    return !isLocked()
  }, 60_000)

/** Enters the PIN in Android's dialog. Its content can't be read, so this works blind. */
export async function confirm(pin: string): Promise<void> {
  const asks = () => sh('dumpsys window displays | grep mCurrentFocus').includes('BiometricPrompt')
  await until('the question', asks)
  await until('the answer to be taken', async () => {
    await type(pin)
    return !asks()
  }, 40_000)
}

/** Clears all data. Notifications are allowed by default. */
export const reset = ({ granted = true } = {}): void => {
  sh('logcat -b crash -c')
  sh(`pm clear ${APP}`)
  sh(`cmd appops set ${APP} SCHEDULE_EXACT_ALARM ${granted ? 'allow' : 'default'}`)
  sh(`pm ${granted ? 'grant' : 'revoke'} ${APP} android.permission.POST_NOTIFICATIONS`)
  if (!granted) sh(`pm clear-permission-flags ${APP} android.permission.POST_NOTIFICATIONS user-set user-fixed`)
}

/** Deletes the app's own files. Keys that Android keeps for it stay. */
export const forget = (): void => void sh(`run-as ${APP} sh -c 'rm -rf app_webview shared_prefs files databases'`)

/** Swipes the app out of the recent apps and ends the process. Alarms stay active. */
export async function swipeAway(): Promise<void> {
  const pid = sh(`pidof ${APP} || true`)
  sh('input keyevent KEYCODE_HOME')
  await sleep(600)
  const task = /Task\{\S+ #(\d+) type=standard A=\d+:com\.aldrenstudios\.kaj/.exec(sh('dumpsys activity recents'))?.[1]
  if (task) sh(`am stack remove ${task}`)
  if (pid) sh(`run-as ${APP} kill -9 ${pid} 2>/dev/null || true`)
  await until('the process to end', () => sh(`pidof ${APP} || true`) !== pid)
}
/** Whether the app is on screen */
export const visible = (): boolean => /ResumedActivity.*aldrenstudios/.test(sh('dumpsys activity activities'))

export interface Notice {
  tag: string
  channel: string
  title: string
  text: string
  actions: string[]
}
/** KAJ's notifications */
export function notices(): Notice[] {
  const dump = sh('dumpsys notification --noredact')
  const list = dump.slice(dump.indexOf('Notification List:'), dump.indexOf('mArchive') > 0 ? dump.indexOf('mArchive') : undefined)
  return list
    .split(/\n {4}NotificationRecord\(/)
    .slice(1)
    // Android adds a summary if there are several
    .filter((r) => r.includes(`pkg=${APP}`) && !r.includes('AUTOGROUP_SUMMARY'))
    .map((r) => ({
      tag: /tag=(.*?) importance=/.exec(r)?.[1] ?? '',
      channel: /mChannelId=?'?(\w+)/.exec(r)?.[1] ?? /channel=(\w+)/.exec(r)?.[1] ?? '',
      title: /android\.title=\w+ \((.*)\)/.exec(r)?.[1] ?? '',
      text: /android\.text=\w+ \((.*)\)/.exec(r)?.[1] ?? '',
      actions: [...r.matchAll(/\[\d\] "(.*?)" ->/g)].map((m) => m[1]!),
    }))
}

/** Times of the next alarms */
export function alarms(): { at: number; kind: string }[] {
  const dump = sh('dumpsys alarm')
  const out: { at: number; kind: string }[] = []
  for (const m of dump.matchAll(/(RTC\w*) #\d+: Alarm\{\S+ type \d origWhen (\d+) whenElapsed \d+ com\.aldrenstudios\.kaj\}[\s\S]*?tag=(\S+)/g))
    out.push({ at: Number(m[2]), kind: m[3]!.split('.').at(-1)! })
  return out
}

// System

/** Changes the clock. Alarms that are due go off immediately. */
export const setClock = (at: number | Date): void => {
  sh('settings put global auto_time 0')
  sh(`cmd alarm set-time ${Number(at)}`)
}
export const clock = (): number => Number(sh('date +%s%3N'))
export const forward = (minutes: number): void => setClock(clock() + minutes * 60_000)
/** Back to the real time */
export const resetClock = (zone = 'Europe/Paris'): void => {
  sh(`cmd alarm set-timezone ${zone}`)
  setClock(Date.now())
}

/** Taps something outside the app, e.g. a button in a notification */
export async function tap(what: string): Promise<void> {
  const spot = await until(`"${what}" on the screen`, () => {
    const ui = sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml')
    const safe = what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const m = new RegExp(`<node [^>]*?(?:text|content-desc)="${safe}"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(ui)
    return m && [(Number(m[1]) + Number(m[3])) / 2, (Number(m[2]) + Number(m[4])) / 2]
  }).catch((e: Error) => {
    const path = join(tmpdir(), 'kaj-phone.png')
    picture(path)
    throw new Error(`${e.message}. What was there instead: ${path}`)
  })
  sh(`input tap ${spot[0]} ${spot[1]}`)
}
/** Snoozes notifications of other apps. Only the first one in the list shows its buttons. */
export function hushOthers(): void {
  for (const key of sh('cmd notification list').split('\n'))
    if (key.includes('|') && !key.includes(`|${APP}|`)) sh(`cmd notification snooze --for 3600000 '${key}'`)
}
/** Taps a button in KAJ's notification */
export async function press(button: string): Promise<void> {
  hushOthers()
  sh('cmd statusbar expand-notifications')
  await sleep(700)
  await tap(button)
  await sleep(300)
  sh('cmd statusbar collapse')
}
