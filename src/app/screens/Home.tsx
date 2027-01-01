import { useEffect, useMemo } from 'react'
import { addDays, weekday } from '../../core/time'
import { arrange, type Band, type Item } from '../../core/status'
import { dueLabel, MONTHS, sayClock, sayDay, shortDay, WEEKDAYS, type Voice } from '../../core/describe'
import { here, stamp, useStore } from '../store'
import { useNow, useVoice } from '../clock'
import { open } from '../nav'
import { moveTo } from '../moves'
import { useSyncStatus } from '../sync'
import { setLit } from '../theme'
import { Icon } from '../parts/Icon'
import { Big } from '../parts/Row'
import { Rows } from '../parts/Rows'
import { Ridge } from '../parts/Ridge'
import { ridges } from '../parts/ridges'
import { carried, followHand, hand } from '../parts/hands'
import { RingWarning } from '../parts/RingWarning'

const NAMES: Record<Band, string> = {
  now: 'Now',
  today: 'Today',
  week: 'Within a week',
  month: 'Within a month',
  later: 'Later',
}
const GROUND = [0.35, 0.5, 0.62, 0.66, 0.6, 0.46, 0.3]
const EXAMPLES = ['Call mum on Sunday', 'Gym 3 times a week', 'Pay rent every 1st', 'Water plants every 5 days']

export function Home() {
  const { reminders, logs } = useStore()
  const now = useNow()
  const voice = useVoice()
  const zone = here()
  const bands = useMemo(() => arrange(reminders, logs, now, zone), [reminders, logs, now, zone])
  const hills = useMemo(() => ridges(reminders, logs, now, zone), [reminders, logs, now, zone])
  const inHand = carried.use()
  const due = bands.now.length > 0
  useEffect(() => setLit(due), [due])
  const doneToday = useMemo(
    () => logs.filter((l) => l.kind === 'done' && l.day === voice.today).length,
    [logs, voice.today],
  )

  const target = (band: Band) => (inHand && inHand.over === band && inHand.from !== band ? 'target' : '')
  const far = ['today', 'week', 'month', 'later'] as const

  return (
    <div className={`home ${due ? 'lit' : ''}`}>
      {/* Nearest first. The layout reverses the order so that it ends up at the bottom. */}
      <main className={`land ${inHand ? 'carrying' : ''}`}>
        <section className="band now" data-band="now" aria-label="Now">
          <Ridge heights={GROUND} />
          <Now items={bands.now} bands={bands} voice={voice} empty={reminders.length === 0} doneToday={doneToday} />
        </section>
        {far.map((band) => {
          const items = bands[band]
          const bare = items.length === 0
          return (
            <section
              key={band}
              className={`band ${band} ${bare ? 'bare' : ''} ${target(band)}`}
              data-band={band}
              aria-label={NAMES[band]}
              aria-hidden={bare && !inHand}
            >
              <Ridge heights={hills[band]} />
              {band === 'week' && (
                <div className="days" aria-hidden="true">
                  {[1, 2, 3, 4, 5, 6].map((n) => {
                    const day = addDays(voice.today, n)
                    return (
                      <span key={n} className={inHand?.day === day ? 'on' : ''}>
                        {shortDay(weekday(day))}
                      </span>
                    )
                  })}
                </div>
              )}
              <h2>{NAMES[band]}</h2>
              <Rows items={items} band={band} voice={voice} />
            </section>
          )
        })}
        <Sky voice={voice} now={now} />
      </main>
      <Dock />
      <Float voice={voice} />
    </div>
  )
}

interface NowProps {
  items: Item[]
  bands: Record<Band, Item[]>
  voice: Voice
  empty: boolean
  doneToday: number
}

function Now({ items, bands, voice, empty, doneToday }: NowProps) {
  const [first, ...rest] = items
  const past = doneToday > 0 && (
    <button type="button" className="past" onClick={() => open({ name: 'done' })}>
      {doneToday} done today
      <Icon name="next" />
    </button>
  )
  if (first)
    return (
      <>
        <div className={rest.length ? 'wide' : ''}>
          <Big key={first.reminder.id} item={first} band="now" voice={voice} />
          <Rows items={rest} band="now" voice={voice} />
        </div>
        <RingWarning />
        {past}
      </>
    )
  if (empty)
    return (
      <div className="calm">
        <b>Nothing to remember yet.</b>
        <p>Type it as a normal sentence, for example:</p>
        <div className="tries">
          {EXAMPLES.map((text) => (
            <button key={text} type="button" className="chip" onClick={() => open({ name: 'write', text })}>
              {text}
            </button>
          ))}
        </div>
      </div>
    )
  const next = [...bands.today, ...bands.week, ...bands.month, ...bands.later].find((i) => i.status.occ && !i.reminder.paused)
  return (
    <>
      <div className="calm">
        <b>Nothing right now.</b>
        {next && <p>{nextLine(next, voice)}</p>}
      </div>
      <RingWarning />
      {past}
    </>
  )
}

function nextLine({ reminder, status }: Item, voice: Voice): string {
  const { title } = reminder
  const occ = status.occ!
  const name = title.length > 40 ? `${title.slice(0, 38).trimEnd()}…` : title
  if (status.snoozed === null && !occ.time && occ.from !== occ.to)
    return `Next is ${name}, some time before ${sayDay(addDays(occ.to, 1), voice.today)}.`
  return `Next is ${name}, ${dueLabel(reminder, status, voice, here())}.`
}

function Sky({ voice, now }: { voice: Voice; now: number }) {
  const sync = useSyncStatus()
  const { account } = useStore()
  const [, month, date] = voice.today.split('-')
  const { clock } = here().local(now)
  return (
    <header className="sky">
      <h1>
        {WEEKDAYS[weekday(voice.today) - 1]} {+date!} {MONTHS[+month! - 1]}
      </h1>
      <p>
        {sayClock(clock, voice.h12)}
        {account && sync === 'offline' && '. Offline, will sync later'}
        {account && sync === 'error' && '. Cannot sync right now, trying again'}
      </p>
    </header>
  )
}

const Dock = () => (
  <div className="dock">
    <button type="button" className="say" onClick={() => open({ name: 'write' })} aria-keyshortcuts="n">
      <span>Remind me to…</span>
      <kbd aria-hidden="true">N</kbd>
    </button>
    <nav aria-label="Pages">
      <button type="button" className="square" aria-label="Menu" onClick={() => open({ name: 'menu' })}>
        <Icon name="menu" />
      </button>
      <button type="button" className="link" onClick={() => open({ name: 'find' })}>
        Search
      </button>
      <button type="button" className="link" onClick={() => open({ name: 'done' })}>
        Done
      </button>
      <button type="button" className="link" onClick={() => open({ name: 'settings' })}>
        Settings
      </button>
    </nav>
  </div>
)

/** The dragged row. It gets smaller further up. */
function Float({ voice }: { voice: Voice }) {
  const c = carried.use()
  const { prefs } = useStore()
  useEffect(() => {
    if (c) followHand()
  }, [c])
  if (!c) return null
  const over = c.over ?? c.from
  const stays = over === c.from && !c.day
  const m = stays ? null : moveTo(c.item, over, c.day, { now: stamp(), zone: here(), voice, prefs })
  return (
    <div
      className={`float ${over}`}
      aria-hidden="true"
      ref={(el) => {
        hand.el = el
        followHand()
      }}
    >
      <span>{c.item.reminder.title}</span>
      <small>{m ? m.text : stays || over === 'now' ? 'Drag to another day' : 'Cannot go here'}</small>
    </div>
  )
}
