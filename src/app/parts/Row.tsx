import { useRef, type ReactNode } from 'react'
import type { Band, Item } from '../../core/status'
import { dueLabel, lateLine, type Voice } from '../../core/describe'
import { here, stamp, useStore } from '../store'
import { open } from '../nav'
import { cannot, move, tick } from '../doing'
import { moveTo, type Context } from '../moves'
import { carried, useHands, type Carried } from './hands'
import { Icon } from './Icon'

interface Props {
  item: Item
  band: Band
  voice: Voice
  /** Already removed, only shown for the animation */
  leaving?: 'done' | 'moved'
}

function useRow({ item, band, voice }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const { prefs } = useStore()
  const context = (): Context => ({ now: stamp(), zone: here(), voice, prefs })
  const hands = useHands(ref, {
    item,
    band,
    today: voice.today,
    onDone: () => tick(item),
    onLater: () => open({ name: 'later', id: item.reminder.id }),
    onDrop(c: Carried) {
      if (!c.over || (c.over === band && !c.day)) return
      const m = moveTo(item, c.over, c.day, context())
      if (m) move(item, m)
      else if (c.over !== 'now') cannot('This one repeats, so it can only move within a week.')
    },
  })
  return { ref, hands }
}

const Swipe = ({ children }: { children: ReactNode }) => (
  <div className="swipe">
    <div className="hint" aria-hidden="true">
      <span>Done</span>
      <span>Later</span>
    </div>
    {children}
  </div>
)

export function Row(props: Props) {
  const { item, voice, leaving } = props
  const { reminder: r, status: s } = item
  const { ref, hands } = useRow(props)
  const held = carried.use()?.item.reminder.id === r.id
  const on = s.doneToday || leaving === 'done'
  const due = dueLabel(r, s, voice, here())
  return (
    <Swipe>
      <div ref={ref} className={`row ${held ? 'held' : ''} ${leaving === 'done' ? 'done' : ''} ${r.paused ? 'paused' : ''}`} {...hands}>
        <button
          type="button"
          className={`tick ${on ? 'on' : ''}`}
          aria-label={on ? `Undo ${r.title}` : `Done with ${r.title}`}
          aria-pressed={on}
          onClick={() => tick(item)}
        >
          <i>
            <Icon name="check" />
          </i>
        </button>
        <button type="button" className="open" onClick={() => open({ name: 'write', id: r.id })}>
          <span className="title">{r.title}</span>
          <span className="due">{due}</span>
        </button>
      </div>
    </Swipe>
  )
}

/** The most urgent reminder */
export function Big(props: Props) {
  const { item, voice } = props
  const { reminder: r, status: s } = item
  const { ref, hands } = useRow(props)
  const held = carried.use()?.item.reminder.id === r.id
  const size = r.title.length > 44 ? 'longer' : r.title.length > 20 ? 'long' : ''
  return (
    <div className="big">
      <Swipe>
        <div ref={ref} className={`row ${held ? 'held' : ''}`} {...hands}>
          <button type="button" className="open" onClick={() => open({ name: 'write', id: r.id })}>
            <span className={`title ${size}`}>{r.title}</span>
          </button>
        </div>
      </Swipe>
      <p>{lateLine(r, s, voice, stamp())}</p>
      {r.note && <p className="note">{r.note}</p>}
      <div className="acts">
        <button type="button" className="btn" onClick={() => tick(item)}>
          Done
        </button>
        <button type="button" className="btn line" onClick={() => open({ name: 'later', id: r.id })}>
          Later
        </button>
      </div>
    </div>
  )
}
