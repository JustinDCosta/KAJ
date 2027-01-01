import type { Day } from '../core/time'

/** An action from a notification or the widget */
export interface Act {
  rid: string
  key: string
  day: Day
  at: number
  kind: 'done' | 'skip' | 'snooze' | 'undo'
  until?: number
}
