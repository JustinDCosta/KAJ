/** Landing page. The text field uses the same parser as the app. */
import './pages'
import { addDays, DAY, weekday, zone } from '../core/time'
import { assess, type Band } from '../core/status'
import { defaultPrefs, type Reminder } from '../core/model'
import { nudgesFor } from '../core/nudges'
import { parse } from '../core/parse'
import { dueLabel, sayClock, sayDay, saySentence, shortDay, type Voice } from '../core/describe'

const z = zone()
const parts = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'numeric' }).formatToParts(0).map((p) => p.type)
const dayFirst = parts.indexOf('day') < parts.indexOf('month')
const h12 = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ?? false
const voice = (): Voice => ({ today: z.local(Date.now()).day, h12 })

const PLACE: Record<Band, string> = {
  now: "It's already due.",
  today: "That's today, near the front.",
  week: "That's within a week, on the green hill.",
  month: "That's a few weeks away, on the second hill.",
  later: "That's far away, all the way at the back.",
}

const input = document.querySelector<HTMLInputElement>('#try')!
const said = document.querySelector('#said')!
const keep = document.querySelector<HTMLAnchorElement>('#keep')!
const idle = said.innerHTML

document.querySelectorAll('.days span').forEach((el, i) => {
  el.textContent = shortDay(weekday(addDays(voice().today, i + 1)))
})

function show(): void {
  document.querySelector('.yours')?.remove()
  const text = input.value.trim()
  keep.href = text ? `/app?text=${encodeURIComponent(text)}` : '/app'
  if (!text) {
    said.innerHTML = idle
    return
  }
  const now = Date.now()
  const { today } = voice()
  const p = parse(text, { now, zone: z, prefs: defaultPrefs, dayFirst })
  const r: Reminder = {
    id: 'try',
    title: p.title || '…',
    note: '',
    rule: p.rule ?? { kind: 'once', from: today, to: today, times: [] },
    alert: p.alert ?? 'ring',
    tags: [],
    snooze: null,
    paused: false,
    created: now,
    since: now,
    deleted: false,
  }
  const s = assess(r, [], now, z)
  const first = nudgesFor(r, [], now, now + 400 * DAY, z, defaultPrefs)[0]

  const sentence = document.createElement('b')
  sentence.textContent = saySentence(r.rule, voice())
  let rest = ` ${PLACE[s.band]}`
  if (first) {
    const at = z.local(first.at)
    rest += ` First nudge ${sayDay(at.day, today)} at ${sayClock(at.clock, h12)}.`
  }
  said.replaceChildren(sentence, rest)

  const list = document.querySelector(`[data-rows="${s.band}"]`)
  if (!list) return
  const row = document.createElement('li')
  row.className = 'row yours'
  const open = document.createElement('span')
  open.className = 'open'
  for (const [name, value] of [
    ['title', r.title],
    ['due', dueLabel(r, s, voice(), z)],
  ] as const) {
    const el = document.createElement('span')
    el.className = name
    el.textContent = value
    open.append(el)
  }
  row.append(open)
  list.prepend(row)
}

input.addEventListener('input', show)
input.form!.addEventListener('submit', (e) => {
  e.preventDefault()
  location.href = keep.href
})
document.querySelectorAll<HTMLButtonElement>('[data-say]').forEach((b) =>
  b.addEventListener('click', () => {
    input.value = b.textContent!.trim()
    show()
    input.focus({ preventScroll: true })
  }),
)
if (input.value) show()
