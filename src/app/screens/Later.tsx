import { useMemo } from 'react'
import { addDays, HOUR, MINUTE, weekday, type Zone } from '../../core/time'
import { repeats } from '../../core/rule'
import type { Prefs } from '../../core/model'
import { assess, type Item } from '../../core/status'
import { outsideQuiet } from '../../core/nudges'
import { sayClock, sayDate, shortDay, thisMonth, thisWeek, type Voice } from '../../core/describe'
import { here, reschedule, snooze, useStore } from '../store'
import { useNow, useVoice } from '../clock'
import { back } from '../nav'
import { move, skip } from '../doing'
import { sayInstant } from '../moves'
import { Sheet } from '../parts/Sheet'

interface Option {
  name: string
  at: number
}

function options({ status: s }: Item, now: number, z: Zone, prefs: Prefs, voice: Voice): Option[] {
  const { today } = voice
  const morning = outsideQuiet(prefs.morning, prefs)
  const evening = z.instant(today, outsideQuiet(prefs.evening, prefs))
  const clock = s.occ?.time ?? morning
  const out: Option[] = []
  // Minutes only make sense if it's due around now
  if (s.late || s.band === 'today') {
    const minute = Math.floor(now / MINUTE) * MINUTE
    out.push({ name: 'In 10 minutes', at: minute + 10 * MINUTE }, { name: 'In an hour', at: minute + HOUR })
    if (evening - now > 2 * HOUR) out.push({ name: 'This evening', at: evening })
  }
  const on = (days: number) => z.instant(addDays(today, days), clock)
  out.push({ name: 'Tomorrow', at: on(1) })
  const toSaturday = (6 - weekday(today) + 7) % 7
  if (toSaturday > 1) out.push({ name: 'On Saturday', at: on(toSaturday) })
  const toWeek = (prefs.weekStart - weekday(today) + 7) % 7 || 7
  if (toWeek > 1 && toWeek !== toSaturday) out.push({ name: 'Next week', at: on(toWeek) })
  return out.filter((o) => o.at > now)
}

export function Later({ id }: { id: string }) {
  const { reminders, logs, prefs } = useStore()
  const now = useNow()
  const voice = useVoice()
  const z = here()
  const r = reminders.find((x) => x.id === id)
  const own = useMemo(() => logs.filter((l) => l.rid === id), [logs, id])
  if (!r) return null
  const item: Item = { reminder: r, logs: own, status: assess(r, own, now, z) }
  const c = { now, zone: z, voice, prefs }

  const until = (at: number) => {
    const day = z.local(at)
    // There's nothing to postpone without a date, so offer dates
    const run = item.status.occ
      ? () => snooze(id, at)
      : () => reschedule(id, { kind: 'once', from: day.day, to: day.day, times: [] })
    move(item, { text: sayInstant(at, c), run })
    back()
  }
  const window = (name: string, from: string, to: string) => {
    move(item, { text: name, run: () => reschedule(id, { kind: 'once', from, to, times: [] }) })
    back()
  }
  const say = (at: number) => {
    const l = z.local(at)
    const clock = sayClock(l.clock, voice.h12)
    return l.day === voice.today ? clock : `${shortDay(weekday(l.day))} ${clock}`
  }
  const week = thisWeek(voice.today, prefs.weekStart)
  const month = thisMonth(voice.today)

  return (
    <Sheet kind="pop" tone="field" label={`Later: ${r.title}`}>
      <h2>{r.title}</h2>
      {options(item, now, z, prefs, voice).map((o) => (
        <button type="button" className="item" key={o.name} onClick={() => until(o.at)}>
          <span>{o.name}</span>
          <span className="val">{say(o.at)}</span>
        </button>
      ))}
      {!repeats(r.rule) && (
        <>
          <button type="button" className="item" onClick={() => window('Any day this week', week.from, week.to)}>
            <span>Any day this week</span>
            <span className="val">by {shortDay(weekday(week.to))}</span>
          </button>
          <button type="button" className="item" onClick={() => window('Any day this month', month.from, month.to)}>
            <span>Any day this month</span>
            <span className="val">by {sayDate(month.to, voice.today)}</span>
          </button>
        </>
      )}
      <PickMoment min={`${voice.today}T${z.local(now).clock}`} onPick={(text) => until(z.instant(text.slice(0, 10), text.slice(11, 16)))} />
      {repeats(r.rule) && item.status.occ && (
        <button
          type="button"
          className="item"
          onClick={() => {
            skip(item)
            back()
          }}
        >
          <span>Skip this one</span>
        </button>
      )}
    </Sheet>
  )
}

function PickMoment({ min, onPick }: { min: string; onPick: (text: string) => void }) {
  // Phones send one change. Desktop browsers send one per key, so wait for blur there.
  const coarse = matchMedia('(pointer: coarse)').matches
  const take = (v: string) => {
    if (v.length >= 16 && v > min) onPick(v)
  }
  return (
    <label className="item picker">
      <span>Pick a day and time</span>
      <input
        className={coarse ? 'over' : 'moment'}
        type="datetime-local"
        aria-label="Pick a day and time"
        min={min}
        defaultValue={min}
        onClick={(e) => {
          try {
            if (coarse) e.currentTarget.showPicker()
          } catch {
            // Opens on its own
          }
        }}
        onChange={(e) => coarse && take(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && take(e.currentTarget.value)}
        onBlur={(e) => !coarse && e.target.value !== min && take(e.target.value)}
      />
    </label>
  )
}
