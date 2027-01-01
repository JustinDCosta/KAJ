import { useMemo, useState } from 'react'
import { assess } from '../../core/status'
import { dueLabel, saySentence } from '../../core/describe'
import { here, useStore } from '../store'
import { useNow, useVoice } from '../clock'
import { open } from '../nav'
import { Bar, Sheet } from '../parts/Sheet'
import { Icon } from '../parts/Icon'

export function Find() {
  const { reminders, logs } = useStore()
  const now = useNow()
  const voice = useVoice()
  const z = here()
  const [text, setText] = useState('')
  const [tag, setTag] = useState<string | null>(null)

  const tags = useMemo(() => [...new Set(reminders.flatMap((r) => r.tags))].sort(), [reminders])
  const items = useMemo(() => {
    const byReminder = Map.groupBy(logs, (l) => l.rid)
    return reminders
      .map((r) => ({ r, s: assess(r, byReminder.get(r.id) ?? [], now, z) }))
      .sort((a, b) => Number(a.s.finished) - Number(b.s.finished) || a.s.due - b.s.due || b.r.created - a.r.created)
  }, [reminders, logs, now, z])

  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = items.filter(({ r }) => {
    if (tag && !r.tags.includes(tag)) return false
    const all = `${r.title} ${r.note} ${r.tags.join(' ')}`.toLowerCase()
    return words.every((w) => all.includes(w.replace(/^#/, '')))
  })

  return (
    <Sheet tone="air" label="Search">
      <Bar>
        <label className="search">
          <Icon name="search" />
          <input
            data-focus=""
            type="search"
            aria-label="Search reminders"
            placeholder="Search"
            value={text}
            enterKeyHint="search"
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      </Bar>
      <div className="body">
        {tags.length > 0 && (
          <div className="chips" role="group" aria-label="Tags">
            {tags.map((t) => (
              <button type="button" key={t} className={`chip ${t === tag ? 'on' : ''}`} aria-pressed={t === tag} onClick={() => setTag(t === tag ? null : t)}>
                {t}
              </button>
            ))}
          </div>
        )}
        <p className="hidden" role="status">
          {found.length} found
        </p>
        <ul>
          {found.slice(0, 200).map(({ r, s }) => (
            <li key={r.id}>
              <button type="button" className="item" onClick={() => open({ name: 'write', id: r.id })}>
                <span>
                  {r.title}
                  <small>{saySentence(r.rule, voice)}</small>
                </span>
                <span className="val">{s.finished ? 'done' : dueLabel(r, s, voice, z)}</span>
              </button>
            </li>
          ))}
        </ul>
        {!found.length && (
          <p className="none">{reminders.length ? 'Nothing with those words.' : 'Nothing to search yet. Everything you write down can be found here.'}</p>
        )}
      </div>
    </Sheet>
  )
}
