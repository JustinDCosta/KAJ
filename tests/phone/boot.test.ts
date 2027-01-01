// Alarms after a reboot. Takes about a minute.
import { afterAll, expect, it } from 'vitest'
import { adb, alarms, clock, close, crashes, notices, open, reset, resetClock, setClock, sh, sleep, unlock, until } from './phone'

const next = () => alarms().filter((a) => a.kind === 'AlarmReceiver').map((a) => a.at)
const PIN = '4711'

afterAll(async () => {
  // Removing the PIN while the phone asks for it would leave the lock screen stuck
  await unlock(PIN)
  sh(`locksettings clear --old ${PIN}`)
  resetClock()
  await close()
}, 90_000)

it('rings after a restart, even before the phone is unlocked', { timeout: 200_000 }, async () => {
  await unlock()
  reset()
  resetClock()
  const page = await open()
  await page.getByRole('button', { name: 'Try it without an account' }).click()
  await page.getByRole('button', { name: 'Remind me to…' }).click()
  await page.getByLabel('What to remember, and when').fill('Call mum in 20 minutes')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const due = await until('the alarm', () => next()[0])
  await close()
  // With a PIN, only the times can be read until the phone is unlocked
  sh(`locksettings set-pin ${PIN}`)

  adb('reboot')
  await sleep(8000)
  adb('wait-for-device')
  await until('Android', () => sh('getprop sys.boot_completed 2>/dev/null || true') === '1', 120_000)
  await until('the alarm to be back', () => next()[0] === due, 40_000)
  expect(sh('dumpsys user | grep -m1 -A12 "UserInfo{0" | grep -o "State: [A-Z_]*" || true')).not.toContain('RUNNING_UNLOCKED')

  setClock(due)
  const locked = await until('a hint', () => notices()[0], 20_000)
  expect(locked).toMatchObject({ title: 'You have a reminder', text: 'Unlock your phone to see it.' })

  await unlock(PIN)
  await until('the reminder itself', () => notices().some((n) => n.title === 'Call mum'), 40_000)
  expect(notices()).toHaveLength(1)
  expect(clock() - due).toBeLessThan(120_000)
  expect(crashes()).toEqual([])
})
