import { useMemo, useState } from 'react'
import { addDays, daysBetween, weekday, type Day } from '../../core/time'
import type { Log } from '../../core/model'
import { dayName, sayClock, sayDate } from '../../core/describe'
import { here, undoLog, useStore } from '../store'
import { touchNow, useVoice } from '../clock'
import { open } from '../nav'
import { Bar, Sheet } from '../parts/Sheet'

const PAGE = 60

export function Done() {
  const { reminders, logs } = useStore()
  const voice = useVoice()
  const z = here()
  const [max, setMax] = useState(PAGE)
  const names = useMemo(() => new Map(reminders.map((r) => [r.id, r])), [reminders])
  const all = useMemo(() => [...logs].filter((l) => names.has(l.rid)).sort((a, b) => b.at - a.at), [logs, names])
  const days = Map.groupBy(all.slice(0, max), (l) => z.local(l.at).day)
  const since = addDays(voice.today, -6)
  const week = all.filter((l) => l.kind === 'done' && l.day >= since).length

  const heading = (d: Day) => {
    const ago = daysBetween(d, voice.today)
    return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago < 7 ? dayName(weekday(d)) : sayDate(d, voice.today)
  }
  const row = (l: Log) => {
    const r = names.get(l.rid)!
    return (
      <li key={l.id} className="item">
        <button type="button" className="grow" onClick={() => open({ name: 'write', id: r.id })}>
          {r.title}
          <small>
            {l.kind === 'skip' ? 'Skipped at ' : ''}
            {sayClock(z.local(l.at).clock, voice.h12)}
          </small>
        </button>
        <button
          type="button"
          className="text"
          aria-label={`Undo ${r.title}`}
          onClick={() => {
            undoLog(l.id)
            touchNow()
          }}
        >
          Undo
        </button>
      </li>
    )
  }

  return (
    <Sheet tone="grass" label="Done">
      <Bar />
      <div className="head">
        <h1>Done</h1>
        <p>{all.length ? `${week} ${week === 1 ? 'thing' : 'things'} in the last seven days.` : 'What you finish shows up here, with the day and time.'}</p>
      </div>
      <div className="body">
        {[...days].map(([day, list]) => (
          <section className="group" key={day}>
            <h2>{heading(day)}</h2>
            <ul>{list.map(row)}</ul>
          </section>
        ))}
        {all.length > max && (
          <button type="button" className="btn line full more" onClick={() => setMax(max + PAGE * 2)}>
            Show older
          </button>
        )}
      </div>
    </Sheet>
  )
}
