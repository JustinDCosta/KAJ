// Actions on reminders, with haptics and undo
import type { Item } from '../core/status'
import { isCounted } from '../core/rule'
import { logId } from '../core/model'
import { touchNow } from './clock'
import { haptic } from './native'
import { finish, here, stamp, undoLog } from './store'
import { say, sayUndo } from './toast'
import type { Move } from './moves'

/** How a row was removed, for its animation */
export const leftBy = new Map<string, 'done' | 'moved'>()

const short = (title: string) => (title.length > 32 ? `${title.slice(0, 30).trimEnd()}…` : title)

export function tick({ reminder: r, status: s }: Item): void {
  if (s.doneToday && s.occ && isCounted(r.rule)) {
    // Already done today, so undo it
    haptic('pick')
    undoLog(logId(r.id, s.occ.key, here().local(stamp()).day, true))
    touchNow()
    return
  }
  const undo = finish(r.id)
  if (!undo) return
  haptic('done')
  leftBy.set(r.id, 'done')
  touchNow()
  sayUndo(`Done: ${short(r.title)}`, () => {
    undo()
    touchNow()
  })
}

export function skip({ reminder: r }: Item): void {
  const undo = finish(r.id, 'skip')
  if (!undo) return
  leftBy.set(r.id, 'moved')
  touchNow()
  sayUndo(`Skipped: ${short(r.title)}`, () => {
    undo()
    touchNow()
  })
}

export function move({ reminder: r }: Item, m: Move): void {
  haptic('drop')
  leftBy.set(r.id, 'moved')
  const undo = m.run()
  touchNow()
  sayUndo(m.text[0]!.toUpperCase() + m.text.slice(1), () => {
    undo()
    touchNow()
  })
}

export const cannot = (text: string): void => say(text)
