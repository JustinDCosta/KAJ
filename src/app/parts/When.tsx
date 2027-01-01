// Buttons for all kinds of schedules
import { useState } from 'react'
import { addDays, dateOf, dayInMonth, monthIndex, monthOf, type Day } from '../../core/time'
import type { Rule, Unit } from '../../core/rule'
import { dayName, MONTHS, ordinal, sayDay, thisMonth, thisWeek, WEEKDAYS, type Voice } from '../../core/describe'
import { useStore } from '../store'
import { Calendar } from './Calendar'
import { DateField, Pad, Seg, SelectRow, Step, Toggle } from './controls'
import { flip, TABS, tabOf, toMonth, toTab, type MonthTab } from './whens'

interface Props {
  rule: Rule
  voice: Voice
  onChange: (rule: Rule) => void
}

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1)
const counted = (n: number, unit: string) => (n === 1 ? unit : `${n} ${unit}s`)

export function When({ rule, voice, onChange }: Props) {
  const tab = tabOf(rule)
  return (
    <section>
      <h2 className="hidden">When</h2>
      <Seg label="How often" value={tab} options={TABS} onChange={(t) => t !== tab && onChange(toTab(rule, t, voice.today))} />
      <div className="sub">
        {(rule.kind === 'someday' || rule.kind === 'once') && <Once rule={rule} voice={voice} onChange={onChange} />}
        {rule.kind === 'daily' && <Start rule={rule} voice={voice} onChange={onChange} unit="day" />}
        {(rule.kind === 'weekdays' || rule.kind === 'perweek') && <Week rule={rule} voice={voice} onChange={onChange} />}
        {(rule.kind === 'dates' || rule.kind === 'nth' || rule.kind === 'span' || rule.kind === 'permonth') && (
          <Month rule={rule} voice={voice} onChange={onChange} />
        )}
        {rule.kind === 'yearly' && <Year rule={rule} voice={voice} onChange={onChange} />}
        {rule.kind === 'after' && <After rule={rule} voice={voice} onChange={onChange} />}
      </div>
    </section>
  )
}

type Of<K extends Rule['kind']> = Props & { rule: Extract<Rule, { kind: K }> }

function Once({ rule, voice, onChange }: Of<'once' | 'someday'>) {
  const { prefs } = useStore()
  const { today } = voice
  const from = rule.kind === 'once' ? rule.from : null
  const to = rule.kind === 'once' ? rule.to : null
  const [range, setRange] = useState(from !== to)
  const tomorrow = addDays(today, 1)
  const quick: [string, Day, Day][] = [
    ['Today', today, today],
    ['Tomorrow', tomorrow, tomorrow],
    ['This week', thisWeek(today, prefs.weekStart).from, thisWeek(today, prefs.weekStart).to],
    ['This month', thisMonth(today).from, thisMonth(today).to],
  ]
  const set = (a: Day, b: Day) =>
    onChange({ kind: 'once', from: a, to: b, times: a === b ? rule.times : rule.times.slice(0, 1), ...(rule.lead ? { lead: rule.lead } : {}) })

  const pick = (day: Day) => {
    if (range && from && from === to && day > from) set(from, day)
    else set(day, day)
  }

  return (
    <>
      <div className="chips">
        {quick.map(([name, a, b]) => {
          const on = from === a && to === b
          return (
            <button
              type="button"
              key={name}
              className={`chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              onClick={() => {
                setRange(a !== b)
                set(a, b)
              }}
            >
              {name}
            </button>
          )
        })}
        <button
          type="button"
          className={`chip ${rule.kind === 'someday' ? 'on' : ''}`}
          aria-pressed={rule.kind === 'someday'}
          onClick={() => onChange({ kind: 'someday', times: [] })}
        >
          No date
        </button>
      </div>
      <Calendar today={today} weekStart={prefs.weekStart} from={from} to={to} onPick={pick} />
      <Toggle
        on={range}
        onChange={(on) => {
          setRange(on)
          if (!on && from && to !== from) set(from, from)
        }}
      >
        Any day between two dates
        {range && <small>{from && from !== to ? 'Pick again to change it.' : 'Pick the first day, then the last.'}</small>}
      </Toggle>
    </>
  )
}

interface EveryProps extends Props {
  rule: Extract<Rule, { every: number; from: Day }>
  unit: Unit
}
const Every = ({ rule, unit, onChange }: EveryProps) => (
  <div className="item">
    <span>Every</span>
    <Step
      label="How often"
      value={rule.every}
      max={99}
      text={counted(rule.every, unit)}
      onChange={(every) => onChange({ ...rule, every })}
    />
  </div>
)

/** "Every 3 days" needs a start date */
function Start(props: EveryProps) {
  const { rule, voice, onChange } = props
  return (
    <div>
      <Every {...props} />
      <DateField
        className="item"
        label="Starts"
        value={rule.from}
        min={voice.today}
        onChange={(day) => day && onChange({ ...rule, from: day })}
      >
        <span>Starts</span>
        <span className="val">{capital(sayDay(rule.from, voice.today))}</span>
      </DateField>
    </div>
  )
}

function Week({ rule, voice, onChange }: Of<'weekdays' | 'perweek'>) {
  const { prefs } = useStore()
  const { times, until, lead, every, from } = rule
  const common = { every, from, ...(until ? { until } : {}), ...(lead ? { lead } : {}) }
  const any = rule.kind === 'perweek'
  return (
    <div>
      {any ? (
        <div className="item">
          <span>How many days a week</span>
          <Step label="Days a week" value={rule.count} max={6} text={String(rule.count)} onChange={(count) => onChange({ ...rule, count })} />
        </div>
      ) : (
        <div className="pads" role="group" aria-label="Days of the week">
          {Array.from({ length: 7 }, (_, i) => ((prefs.weekStart - 1 + i) % 7) + 1).map((d) => (
            <Pad key={d} on={rule.days.includes(d)} label={dayName(d)} onPress={() => onChange({ ...rule, days: flip(rule.days, d) })}>
              {dayName(d).slice(0, 2)}
            </Pad>
          ))}
        </div>
      )}
      <Toggle
        on={any}
        onChange={(on) =>
          onChange(
            on
              ? { kind: 'perweek', count: 3, start: prefs.weekStart, times: times.slice(0, 1), ...common }
              : { kind: 'weekdays', days: [1, 3, 5], times, ...common },
          )
        }
      >
        Any days, just count them
      </Toggle>
      <Every rule={rule} voice={voice} onChange={onChange} unit="week" />
    </div>
  )
}

const MONTH_TABS: readonly (readonly [MonthTab, string])[] = [
  ['dates', 'Dates'],
  ['nth', 'Weekday'],
  ['span', 'Between'],
  ['permonth', 'Any days'],
]
const NTH: readonly (readonly [number, string])[] = [
  [1, 'First'],
  [2, 'Second'],
  [3, 'Third'],
  [4, 'Fourth'],
  [-1, 'Last'],
]

function Month({ rule, voice, onChange }: Of<MonthTab>) {
  const [ending, setEnding] = useState(false)
  const dates = Array.from({ length: 31 }, (_, i) => i + 1)
  const inSpan = (n: number) =>
    rule.kind === 'span' &&
    (rule.last < 0 ? n > rule.first : rule.last >= rule.first ? n > rule.first && n < rule.last : n > rule.first || n < rule.last)

  /** The first tap sets the start, the second one the end */
  const span = (n: number) => {
    if (rule.kind !== 'span') return
    onChange(ending && n !== rule.first ? { ...rule, last: n } : { ...rule, first: n === -1 ? 28 : n, last: n })
    setEnding(!ending || n === rule.first)
  }

  return (
    <div className="sub">
      <Seg label="Which days of the month" value={rule.kind} options={MONTH_TABS} onChange={(t) => t !== rule.kind && onChange(toMonth(rule, t, voice.today))} />
      {(rule.kind === 'dates' || rule.kind === 'span') && (
        <div className="pads" role="group" aria-label="Dates">
          {dates.map((n) => (
            <Pad
              key={n}
              on={rule.kind === 'dates' ? rule.dates.includes(n) : n === rule.first || n === rule.last}
              label={`The ${ordinal(n)}`}
              className={inSpan(n) ? 'in' : ''}
              onPress={() => (rule.kind === 'dates' ? onChange({ ...rule, dates: flip(rule.dates, n) }) : span(n))}
            >
              {n}
            </Pad>
          ))}
          <Pad
            on={rule.kind === 'dates' ? rule.dates.includes(-1) : rule.last === -1}
            label="The last day of the month"
            className="span3"
            onPress={() => (rule.kind === 'dates' ? onChange({ ...rule, dates: flip(rule.dates, -1) }) : span(-1))}
          >
            Last day
          </Pad>
        </div>
      )}
      {rule.kind === 'span' && <p className="small">{ending ? 'Now pick the last day.' : 'Pick the first day, then the last.'}</p>}
      {rule.kind === 'nth' && (
        <>
          <div className="chips" role="group" aria-label="Which one">
            {NTH.map(([n, name]) => (
              <button type="button" key={n} className={`chip ${rule.n === n ? 'on' : ''}`} aria-pressed={rule.n === n} onClick={() => onChange({ ...rule, n })}>
                {name}
              </button>
            ))}
          </div>
          <div className="pads" role="group" aria-label="Day of the week">
            {WEEKDAYS.map((name, i) => (
              <Pad key={name} on={rule.day === i + 1} label={name} onPress={() => onChange({ ...rule, day: i + 1 })}>
                {name.slice(0, 2)}
              </Pad>
            ))}
          </div>
        </>
      )}
      <div>
        {rule.kind === 'permonth' && (
          <div className="item">
            <span>How many days a month</span>
            <Step label="Days a month" value={rule.count} max={28} text={String(rule.count)} onChange={(count) => onChange({ ...rule, count })} />
          </div>
        )}
        <Every rule={rule} voice={voice} onChange={onChange} unit="month" />
      </div>
    </div>
  )
}

function Year({ rule, voice, onChange }: Of<'yearly'>) {
  const { prefs } = useStore()
  // The next time this date comes up
  const index = Math.floor(monthIndex(voice.today) / 12) * 12 + rule.month - 1
  const soon = dayInMonth(index, rule.date)
  const next = soon >= voice.today ? soon : dayInMonth(index + 12, rule.date)
  return (
    <div>
      <Calendar
        today={voice.today}
        weekStart={prefs.weekStart}
        from={next}
        to={next}
        onPick={(day) => onChange({ ...rule, month: monthOf(day), date: dateOf(day) })}
      />
      <p className="small">
        {rule.date} {MONTHS[rule.month - 1]}
      </p>
      <Every rule={rule} voice={voice} onChange={onChange} unit="year" />
    </div>
  )
}

const UNITS: readonly (readonly [Unit, string])[] = [
  ['day', 'Days'],
  ['week', 'Weeks'],
  ['month', 'Months'],
  ['year', 'Years'],
]

function After({ rule, voice, onChange }: Of<'after'>) {
  return (
    <div>
      <p className="small">Counts from the day you last did it, not from the calendar.</p>
      <div className="item">
        <span>Again after</span>
        <Step label="How many" value={rule.every} max={99} text={`${rule.every} ${rule.unit}${rule.every === 1 ? '' : 's'}`} onChange={(every) => onChange({ ...rule, every })} />
      </div>
      <SelectRow label="Unit" value={rule.unit} options={UNITS} onChange={(unit) => onChange({ ...rule, unit: unit as Unit })}>
        Counted in
      </SelectRow>
      <DateField className="item" label="First time" value={rule.from} min={voice.today} onChange={(day) => day && onChange({ ...rule, from: day })}>
        <span>First time</span>
        <span className="val">{capital(sayDay(rule.from, voice.today))}</span>
      </DateField>
    </div>
  )
}
