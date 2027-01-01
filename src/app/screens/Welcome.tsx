import type { Band } from '../../core/status'
import { startGuest } from '../store'
import { open } from '../nav'
import { Ridge } from '../parts/Ridge'

/** Example reminders */
const SCENE: { band: Band; heights: number[]; rows: [string, string][] }[] = [
  { band: 'today', heights: [0.16, 0.2, 0.3, 0.72, 0.95, 0.5, 0.28, 0.2], rows: [['Take the bins out', '18:00'], ['Call Nadia', '20:30']] },
  { band: 'week', heights: [0.25, 0.6, 0.32, 0.92, 0.35, 0.24], rows: [['Gym', '1 of 3'], ['Pay rent', 'by Tue']] },
  { band: 'month', heights: [0.3, 0.24, 0.4, 0.86, 0.62, 0.3, 0.26, 0.5, 0.36, 0.24, 0.32, 0.26], rows: [['Haircut', 'any day']] },
  { band: 'later', heights: [0.24, 0.32, 0.56, 0.36, 0.32, 0.5, 0.9, 0.56, 0.32, 0.32, 0.24], rows: [['Renew passport', 'by 30 Apr']] },
]

export function Welcome() {
  return (
    <div className="home lit welcome">
      <main className="land">
        <section className="band now">
          <Ridge heights={[0.35, 0.5, 0.62, 0.66, 0.6, 0.46, 0.3]} />
          <div className="pitch">
            <p className="name">KAJ</p>
            <h1>Reminders that get louder as they get closer</h1>
            <div className="acts">
              <button type="button" className="btn" onClick={() => open({ name: 'auth', mode: 'up' })}>
                Create account
              </button>
              <button type="button" className="btn line" onClick={() => open({ name: 'auth', mode: 'in' })}>
                Log in
              </button>
            </div>
            <button type="button" className="text" onClick={() => void startGuest()}>
              Try it without an account
            </button>
          </div>
        </section>
        {SCENE.map(({ band, heights, rows }) => (
          <div key={band} className={`band ${band}`} aria-hidden="true">
            <Ridge heights={heights} />
            <ul className="rows">
              {rows.map(([title, due]) => (
                <li key={title} className="row">
                  <span className="open">
                    <span className="title">{title}</span>
                    <span className="due">{due}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="sky" />
      </main>
    </div>
  )
}
