import { useEffect, useMemo, useRef, useState } from 'react'
import type { Band, Item } from '../../core/status'
import type { Voice } from '../../core/describe'
import { leftBy } from '../doing'
import { Row } from './Row'

/** How long a removed row stays for its animation */
const LINGER = { done: 620, moved: 260 }

interface Shown {
  item: Item
  leaving?: 'done' | 'moved'
}

/** List with animated changes */
export function Rows({ items, band, voice }: { items: readonly Item[]; band: Band; voice: Voice }) {
  const before = useRef<readonly Shown[]>([])
  const [swept, sweep] = useState(0)

  const shown = useMemo(() => {
    const here = new Set(items.map((i) => i.reminder.id))
    const out: Shown[] = items.map((item) => ({ item }))
    before.current.forEach((old, i) => {
      if (here.has(old.item.reminder.id) || old.leaving) return
      out.splice(Math.min(i, out.length), 0, { item: old.item, leaving: leftBy.get(old.item.reminder.id) ?? 'moved' })
    })
    return out
    // `swept` removes the rows whose animation is over
  }, [items, swept])

  useEffect(() => {
    before.current = shown
    const gone = shown.filter((s) => s.leaving)
    if (!gone.length) return
    const timer = setTimeout(() => sweep((n) => n + 1), Math.max(...gone.map((s) => LINGER[s.leaving!])))
    return () => clearTimeout(timer)
  }, [shown])

  if (!shown.length) return null
  return (
    <ul className="rows">
      {shown.map(({ item, leaving }) => (
        <li key={item.reminder.id} className={`slot ${leaving ? `leaving ${leaving}` : ''}`} inert={Boolean(leaving)}>
          <Row item={item} band={band} voice={voice} leaving={leaving} />
        </li>
      ))}
    </ul>
  )
}
