import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, DAY, weekStartOf, type Day } from '../../core/time'
import { repeats, type Rule } from '../../core/rule'
import type { Alert, Log, Reminder } from '../../core/model'
import { assess } from '../../core/status'
import { nudgesFor } from '../../core/nudges'
import { parse } from '../../core/parse'
import { dueLabel, sayClock, sayDate, sayDay, sayLead, saySentence, type Voice } from '../../core/describe'
import { addReminder, editReminder, here, removeReminder, useStore, type Draft } from '../store'
import { dayFirst, touchNow, useNow, useVoice } from '../clock'
import { back, open, swap, type Form } from '../nav'
import { sayInstant } from '../moves'
import { say, sayUndo } from '../toast'
import { skip, tick } from '../doing'
import { haptic } from '../native'
import { askToRing } from '../ringing'
import { Bar, EntryContext, Sheet } from '../parts/Sheet'
import { Icon } from '../parts/Icon'
import { DateField, Seg, SelectRow, TimeField, Toggle } from '../parts/controls'
import { When } from '../parts/When'
import { byDefault, isWindow } from '../parts/whens'

const ALERTS: readonly (readonly [Alert, string])[] = [
  ['silent', 'Stay quiet'],
  ['ring', 'Ring'],
  ['insist', 'Keep ringing'],
]
const LEADS = [5, 10, 15, 30, 60, 120, 1440, 2880, 10080, 20160]

interface Props {
  id?: string
  text?: string
  /** The last draft, in case the page was closed by mistake */
  form?: Form
}

export function Write({ id, text = '', form: kept }: Props) {
  const { reminders, logs, prefs } = useStore()
  const now = useNow()
  const voice = useVoice()
  const zone = here()
  const entry = useContext(EntryContext)
  const existing = reminders.find((r) => r.id === id)
  // State when the page was opened, so changes from other devices don't move anything while editing
  const [original] = useState(existing)
  const read = (input: string, ignore: readonly string[]) => parse(input, { now, zone, prefs, dayFirst, ignore })

  const [form, setForm] = useState<Form>(
    () =>
      kept ?? {
        text: original?.title ?? text,
        // Words that are already in the title stay there
        ignore: original ? phrases(original.title, (i) => read(original.title, i).marks) : [],
        tags: original?.tags ?? [],
        note: original?.note ?? '',
      },
  )
  const change = (fields: Partial<Form>) => setForm((f) => ({ ...f, ...fields }))

  const parsed = useMemo(() => read(form.text, form.ignore), [form.text, form.ignore, now, prefs])
  const fallback = original?.rule ?? byDefault(voice.today, zone.local(now).clock)
  const rule = form.rule ?? parsed.rule ?? fallback
  const alert = form.alert ?? parsed.alert ?? original?.alert ?? 'ring'
  const tags = useMemo(() => [...new Set([...form.tags, ...parsed.tags])].slice(0, 12), [form.tags, parsed.tags])
  const draft: Draft = { title: parsed.title.trim(), note: form.note.trim(), rule, alert, tags }

  const changed = original
    ? JSON.stringify(draft) !== JSON.stringify({ title: original.title, note: original.note, rule: original.rule, alert: original.alert, tags: original.tags })
    : form.text.trim() !== ''
  const finished = useRef(false)

  const write = (input: string) => {
    const line = input.replace(/\n+/g, ' ')
    const next = read(line, form.ignore)
    // The last change wins, typed or tapped
    const spoken = next.rule && JSON.stringify(next.rule) !== JSON.stringify(parsed.rule)
    change({ text: line, ...(spoken ? { rule: undefined } : {}), ...(next.alert && next.alert !== parsed.alert ? { alert: undefined } : {}) })
  }

  const save = () => {
    if (!draft.title) return say('Write what it is about first.')
    finished.current = true
    haptic('done')
    if (original) {
      const sameRule = JSON.stringify(rule) === JSON.stringify(original.rule)
      editReminder(original.id, { ...draft, ...(sameRule ? {} : { snooze: null }) })
      touchNow()
      say('Saved')
    } else {
      const made = addReminder(draft)
      touchNow()
      sayUndo(saySentence(rule, voice).slice(0, -1), () => {
        removeReminder(made)
        touchNow()
      })
    }
    back()
    askToRing()
  }

  // Keep the draft
  const latest = useRef({ changed, form })
  latest.current = { changed, form }
  useEffect(() => {
    if (!entry?.closing || finished.current || !latest.current.changed) return
    const { form } = latest.current
    say('Not saved', { label: original ? 'Keep editing' : 'Keep writing', run: () => open({ name: 'write', id, form }) })
  }, [entry?.closing])

  const own = useMemo(() => logs.filter((l) => l.rid === id), [logs, id])
  const status = existing && assess(existing, own, now, zone)
  const item = existing && status && { reminder: existing, logs: own, status }

  return (
    <Sheet label={original ? 'Reminder' : 'New reminder'}>
      <Bar close={!original} />
      <div className={`write ${original ? '' : 'fresh'}`}>
        <Ghost text={form.text} marks={parsed.marks} />
        <textarea
          data-focus={original ? undefined : ''}
          aria-label="What to remember, and when"
          placeholder="Remind me to…"
          value={form.text}
          maxLength={300}
          rows={1}
          enterKeyHint="done"
          autoCapitalize="sentences"
          spellCheck={false}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            save()
          }}
        />
      </div>

      <Reading rule={rule} draft={draft} original={original} own={own} voice={voice} now={now}>
        {parsed.marks.length > 0 && (
          <button
            type="button"
            className="text"
            onClick={() => change({ ignore: [...form.ignore, ...parsed.marks.map((m) => form.text.slice(m.start, m.end).toLowerCase())] })}
          >
            Keep it as words
          </button>
        )}
      </Reading>
      {!original && <Alike text={draft.title} reminders={reminders} logs={logs} voice={voice} now={now} />}

      <div className="controls">
        {original && repeats(original.rule) && <Past logs={own} voice={voice} />}
        <When rule={rule} voice={voice} onChange={(r) => change({ rule: r })} />
        {rule.kind !== 'someday' && <Times rule={rule} voice={voice} onChange={(r) => change({ rule: r })} />}
        <section>
          <h2>When it is time</h2>
          <Seg label="When it is time" value={alert} options={ALERTS} onChange={(a) => change({ alert: a })} />
          <p className="small">
            {alert === 'silent'
              ? 'Shows up without a sound.'
              : alert === 'ring'
                ? 'Rings once. If you ignore it, it comes back later.'
                : `Rings every ${prefs.insistEvery} minutes, six times, until you answer.`}
          </p>
        </section>
        <section>
          <h2 className="hidden">More</h2>
          {rule.kind !== 'someday' && !isWindow(rule) && (
            <SelectRow
              label="Extra notice"
              value={String(rule.lead ?? '')}
              options={[['', 'None'], ...leads(rule.lead).map((m) => [String(m), `${sayLead(m)} before`] as const)]}
              onChange={(v) => {
                const { lead: _, ...rest } = rule
                change({ rule: (v ? { ...rest, lead: +v } : rest) as Rule })
              }}
            >
              Extra notice
            </SelectRow>
          )}
          {repeats(rule) && <Ends rule={rule} voice={voice} onChange={(r) => change({ rule: r })} />}
          <Tags tags={tags} reminders={reminders} onChange={(t) => change({ tags: t.filter((x) => !parsed.tags.includes(x)) })} fixed={parsed.tags} />
        </section>
        <label className="input">
          <span>Note</span>
          <span className="box">
            <textarea value={form.note} maxLength={4000} rows={2} onChange={(e) => change({ note: e.target.value })} />
          </span>
        </label>
        {item && original && (
          <section>
            {repeats(original.rule) && !item.status.finished && !existing.paused && (
              <button
                type="button"
                className="item"
                onClick={() => {
                  finished.current = true
                  skip(item)
                  back()
                }}
              >
                <span>
                  Skip this one
                  <small>The next one comes as planned.</small>
                </span>
              </button>
            )}
            {!item.status.finished && (
              <Toggle
                on={existing.paused}
                onChange={(paused) => {
                  editReminder(original.id, { paused })
                  touchNow()
                }}
              >
                Pause
                <small>Nothing rings until you turn this off.</small>
              </Toggle>
            )}
            <button
              type="button"
              className="item"
              onClick={() => {
                finished.current = true
                const undo = removeReminder(original.id)
                touchNow()
                sayUndo('Deleted', () => {
                  undo()
                  touchNow()
                })
                back()
              }}
            >
              <span>Delete</span>
            </button>
          </section>
        )}
      </div>

      <div className="foot">
        {item && !changed && !item.status.finished && !existing.paused ? (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                tick(item)
                back()
              }}
            >
              {item.status.doneToday ? 'Not done today' : 'Done'}
            </button>
            <button type="button" className="btn line" onClick={() => swap({ name: 'later', id: original!.id })}>
              Later
            </button>
          </>
        ) : (
          <button type="button" className="btn" disabled={!changed} onClick={save}>
            Save
          </button>
        )}
      </div>
    </Sheet>
  )
}

const leads = (own: number | undefined): number[] =>
  own && !LEADS.includes(own) ? [...LEADS, own].sort((a, b) => a - b) : LEADS

/** All phrases that would be read as a schedule */
function phrases(text: string, marks: (ignore: string[]) => { start: number; end: number }[]): string[] {
  const out: string[] = []
  for (let i = 0; i < 20; i++) {
    const found = marks(out)
    if (!found.length) break
    for (const m of found) out.push(text.slice(m.start, m.end).toLowerCase())
  }
  return out
}

/** The highlighted text, shown behind a transparent input */
function Ghost({ text, marks }: { text: string; marks: { start: number; end: number }[] }) {
  const parts = []
  let at = 0
  for (const m of marks) {
    parts.push(text.slice(at, m.start), <mark key={m.start}>{text.slice(m.start, m.end)}</mark>)
    at = m.end
  }
  parts.push(text.slice(at))
  return (
    <div className="ghost" aria-hidden="true">
      {parts}
      {'​'}
    </div>
  )
}

interface ReadingProps {
  rule: Rule
  draft: Draft
  original?: Reminder
  own: Log[]
  voice: Voice
  now: number
  children: React.ReactNode
}

/** Shows how the input was understood */
function Reading({ rule, draft, original, own, voice, now, children }: ReadingProps) {
  const { prefs } = useStore()
  const first = useMemo(() => {
    const probe: Reminder = {
      id: original?.id ?? 'new',
      snooze: original && JSON.stringify(original.rule) === JSON.stringify(rule) ? original.snooze : null,
      paused: false,
      created: now,
      since: original && JSON.stringify(original.rule) === JSON.stringify(rule) ? original.since : now,
      deleted: false,
      ...draft,
    }
    // Look at the next days first, most reminders are near
    for (const days of [8, 62, 400, 1600]) {
      const n = nudgesFor(probe, own, now, now + days * DAY, here(), prefs)[0]
      if (n) return n.at
    }
    return null
  }, [JSON.stringify(rule), draft.alert, original, own, now, prefs])

  const line =
    rule.kind === 'someday'
      ? 'It waits at the far end until you give it a date.'
      : first === null
        ? 'That has already passed.'
        : `${original ? 'Next' : 'First'} nudge ${sayInstant(first, { now, zone: here(), voice, prefs })}.`
  // "Today at 19:00" already says when it rings
  const plain = rule.kind === 'once' && rule.from === rule.to && rule.times.length === 1 && !rule.lead
  const said = plain && first !== null && first === here().instant(rule.from, rule.times[0]!)
  return (
    <div className="reading" aria-live="polite">
      <b>{saySentence(rule, voice)}</b> {!said && <span>{line}</span>} {children}
    </div>
  )
}

interface AlikeProps {
  text: string
  reminders: readonly Reminder[]
  logs: readonly Log[]
  voice: Voice
  now: number
}

/** Warns if there's already a reminder with this title */
function Alike({ text, reminders, logs, voice, now }: AlikeProps) {
  const found = useMemo(() => {
    const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
    if (!words.length) return []
    return reminders
      .map((r) => {
        const title = r.title.toLowerCase()
        return { r, hits: words.filter((w) => title.includes(w)).length / words.length }
      })
      .filter((x) => x.hits >= 0.6)
      .sort((a, b) => b.hits - a.hits)
      .map(({ r }) => ({ r, s: assess(r, logs.filter((l) => l.rid === r.id), now, here()) }))
      .filter((x) => !x.s.finished)
      .slice(0, 2)
  }, [text, reminders, logs, now])
  if (!found.length) return null
  return (
    <div className="alike">
      <p className="small">You already have</p>
      {found.map(({ r, s }) => (
        <button type="button" key={r.id} className="same" onClick={() => swap({ name: 'write', id: r.id })}>
          <span>{r.title}</span>
          <em>{dueLabel(r, s, voice, here())}</em>
        </button>
      ))}
    </div>
  )
}

interface RuleProps {
  rule: Rule
  voice: Voice
  onChange: (r: Rule) => void
}

function Times({ rule, voice, onChange }: RuleProps) {
  const { prefs } = useStore()
  const single = isWindow(rule)
  const times = single ? rule.times.slice(0, 1) : [...rule.times].sort()
  const set = (list: string[]) => onChange({ ...rule, times: [...new Set(list)].sort().slice(0, 24) })
  return (
    <section>
      <h2>{single && rule.kind !== 'after' ? 'Nudge me at' : 'Time'}</h2>
      <div className="chips">
        <button type="button" className={`chip ${times.length ? '' : 'on'}`} aria-pressed={!times.length} onClick={() => set([])}>
          Any time
        </button>
        {times.map((t, i) => (
          <span key={t} className="chip on pair">
            <TimeField className="" label={`Change ${sayClock(t, voice.h12)}`} value={t} onChange={(v) => set(v ? times.with(i, v) : times.filter((x) => x !== t))}>
              {sayClock(t, voice.h12)}
            </TimeField>
            <button type="button" aria-label={`Remove ${sayClock(t, voice.h12)}`} onClick={() => set(times.filter((x) => x !== t))}>
              <Icon name="close" />
            </button>
          </span>
        ))}
        {(!single || !times.length) && <AddTime start={times.at(-1) ?? prefs.evening} has={times.length > 0} onAdd={(t) => set([...times, t])} />}
      </div>
    </section>
  )
}

/** Waits until the picker is closed, because some browsers send every key */
function AddTime({ start, has, onAdd }: { start: string; has: boolean; onAdd: (t: string) => void }) {
  const [value, setValue] = useState('')
  const done = () => {
    if (value) onAdd(value)
    setValue('')
  }
  return (
    <span onBlur={done} onKeyDown={(e) => e.key === 'Enter' && done()}>
      <TimeField
        className="chip"
        label="Add a time"
        value={value || start}
        onChange={(v) => {
          // Phones send a single change at the end
          if (matchMedia('(pointer: coarse)').matches) return v && onAdd(v)
          setValue(v)
        }}
      >
        {value || (has ? 'Add' : 'Pick a time')}
      </TimeField>
    </span>
  )
}

function Ends({ rule, voice, onChange }: RuleProps) {
  const set = (day: Day | '') => {
    const { until: _, ...rest } = rule
    onChange((day ? { ...rest, until: day } : rest) as Rule)
  }
  return (
    <div className="item">
      <DateField className="grow" label="Ends" value={rule.until ?? ''} min={voice.today} onChange={set}>
        <span>Ends</span>
        <span className="val">{rule.until ? sayDate(rule.until, voice.today) : 'Never'}</span>
      </DateField>
      {rule.until && (
        <button type="button" className="text" onClick={() => set('')}>
          Clear
        </button>
      )}
    </div>
  )
}

interface TagProps {
  tags: string[]
  /** Set by the text */
  fixed: string[]
  reminders: readonly Reminder[]
  onChange: (tags: string[]) => void
}

function Tags({ tags, fixed, reminders, onChange }: TagProps) {
  const [text, setText] = useState('')
  const known = useMemo(() => [...new Set(reminders.flatMap((r) => r.tags))].sort(), [reminders])
  const add = () => {
    const tag = text.trim().replace(/^#/, '').toLowerCase().slice(0, 40)
    if (tag) onChange([...new Set([...tags, tag])])
    setText('')
  }
  return (
    <div className="tags">
      <span>Tags</span>
      <div className="chips">
        {[...new Set([...tags, ...known])].slice(0, 30).map((t) => {
          const on = tags.includes(t)
          return (
            <button
              type="button"
              key={t}
              className={`chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              disabled={fixed.includes(t)}
              onClick={() => onChange(on ? tags.filter((x) => x !== t) : [...tags, t])}
            >
              {t}
            </button>
          )
        })}
        <input
          className="chip"
          aria-label="New tag"
          placeholder="New tag"
          value={text}
          maxLength={40}
          size={9}
          enterKeyHint="done"
          onChange={(e) => setText(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ',') return
            e.preventDefault()
            add()
          }}
        />
      </div>
    </div>
  )
}

/** The last five weeks */
function Past({ logs, voice }: { logs: Log[]; voice: Voice }) {
  const { prefs } = useStore()
  const { today } = voice
  const done = logs.filter((l) => l.kind === 'done')
  if (!done.length) return null
  const start = addDays(weekStartOf(today, prefs.weekStart), -28)
  const days = Array.from({ length: 35 }, (_, i) => addDays(start, i))
  const on = new Set(done.map((l) => l.day))
  const last = done.reduce((a, b) => (b.at > a.at ? b : a)).day
  const when = sayDay(last, today).replace('last ', '')
  return (
    <section>
      <h2>
        Done {done.length === 1 ? 'once' : `${done.length} times`}, last {last < addDays(today, -1) ? `on ${when}` : when}
      </h2>
      <div className="weeks" role="img" aria-label={`Done on ${days.filter((d) => on.has(d)).length} of the last ${days.filter((d) => d <= today).length} days`}>
        {days.map((d) => (
          <i key={d} className={`${on.has(d) ? 'done' : d > today ? 'ahead' : ''} ${d === today ? 'today' : ''}`} />
        ))}
      </div>
    </section>
  )
}
