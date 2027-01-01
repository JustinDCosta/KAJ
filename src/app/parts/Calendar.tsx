import { useState } from 'react'
import { addDays, dateOf, dayInMonth, monthIndex, weekday, weekStartOf, type Day } from '../../core/time'
import { dayName, MONTHS, sayDate } from '../../core/describe'
import { Icon } from './Icon'
import { Pad } from './controls'

interface Props {
  today: Day
  weekStart: number
  from: Day | null
  to: Day | null
  onPick: (day: Day) => void
}

/** One month */
export function Calendar({ today, weekStart, from, to, onPick }: Props) {
  const [month, setMonth] = useState(monthIndex(from && from > today ? from : today))
  // The selection can also change from outside, e.g. by typing
  const [seen, setSeen] = useState(from)
  if (from !== seen) {
    setSeen(from)
    if (from && from >= today) setMonth(monthIndex(from))
  }

  const first = dayInMonth(month, 1)
  const last = dayInMonth(month, -1)
  const start = weekStartOf(first, weekStart)
  const lead = (weekday(first) - weekStart + 7) % 7
  const days = Array.from({ length: lead + dateOf(last) }, (_, i) => addDays(start, i))
  const year = Math.floor(month / 12)
  const name = `${MONTHS[month % 12]}${year === Math.floor(monthIndex(today) / 12) ? '' : ` ${year}`}`

  return (
    <div>
      <div className="cal">
        <button type="button" aria-label="Month before" disabled={month <= monthIndex(today)} onClick={() => setMonth(month - 1)}>
          <Icon name="back" />
        </button>
        <span aria-live="polite">{name}</span>
        <button type="button" aria-label="Month after" onClick={() => setMonth(month + 1)}>
          <Icon name="next" />
        </button>
      </div>
      <div className="wd" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{dayName(((weekStart - 1 + i) % 7) + 1).slice(0, 2)}</span>
        ))}
      </div>
      <div className="pads">
        {days.map((d) =>
          d < first ? (
            <span key={d} />
          ) : (
            <Pad
              key={d}
              on={d === from || d === to}
              label={`${dayName(weekday(d))} ${sayDate(d, today)}`}
              className={`${from && to && d > from && d < to ? 'in' : ''} ${d === today ? 'now' : ''}`}
              disabled={d < today}
              onPress={() => onPick(d)}
            >
              {dateOf(d)}
            </Pad>
          ),
        )}
      </div>
    </div>
  )
}
