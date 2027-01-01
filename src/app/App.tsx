import { useEffect, useRef } from 'react'
import { depth, open, stack, type Entry } from './nav'
import { useStore } from './store'
import { hush, toast } from './toast'
import { lock, unlock } from './lock'
import { EntryContext } from './parts/Sheet'
import { Home } from './screens/Home'
import { Welcome } from './screens/Welcome'
import { Write } from './screens/Write'
import { Later } from './screens/Later'
import { Menu } from './screens/Menu'
import { Done } from './screens/Done'
import { Find } from './screens/Find'
import { Settings } from './screens/Settings'
import { Ringing } from './screens/Ringing'
import { Auth, Key } from './screens/Auth'
import { Devices, Leave, NewKey, Password } from './screens/Account'
import { Licences } from './screens/Licences'

export function App() {
  const { ready, account, guest } = useStore()
  const entries = stack.use()
  const locked = lock.use()
  if (locked) return <Locked />
  if (!ready) return null
  return (
    <>
      {account || guest ? <Home /> : <Welcome />}
      {entries.map((e) => (
        <EntryContext value={e} key={e.id}>
          <Page {...e} />
        </EntryContext>
      ))}
      <Toast />
    </>
  )
}

function Page({ screen: s }: Entry) {
  switch (s.name) {
    case 'write':
      return <Write id={s.id} text={s.text} form={s.form} />
    case 'later':
      return <Later id={s.id} />
    case 'menu':
      return <Menu />
    case 'done':
      return <Done />
    case 'find':
      return <Find />
    case 'settings':
      return <Settings />
    case 'ringing':
      return <Ringing />
    case 'auth':
      return <Auth mode={s.mode} />
    case 'key':
      return <Key value={s.value} fresh={s.fresh} />
    case 'devices':
      return <Devices />
    case 'password':
      return <Password />
    case 'newkey':
      return <NewKey />
    case 'leave':
      return <Leave />
    case 'licences':
      return <Licences />
  }
}

function Toast() {
  const t = toast.use()
  const ref = useRef<HTMLDivElement>(null)
  // A popover, so it's above open pages as well
  useEffect(() => {
    const el = ref.current
    if (t && el && !el.matches(':popover-open')) el.showPopover()
  }, [t])
  return (
    <div role="status" aria-live="polite">
      {t && (
        <div key={t.id} ref={ref} popover="manual" className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                hush()
                t.action!.run()
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

const Locked = () => (
  <div className="lock">
    <p className="name">KAJ</p>
    <button type="button" className="btn" onClick={() => void unlock()}>
      Unlock
    </button>
  </div>
)

/**
 * No focus ring after a tap. When a page closes, the focus goes back to the button that opened it, and
 * the ring would show up there.
 */
const root = document.documentElement
window.addEventListener('pointerdown', () => root.setAttribute('data-tapped', ''), true)
window.addEventListener('keydown', (e) => /^(Tab|Escape|Arrow.+)$/.test(e.key) && root.removeAttribute('data-tapped'), true)

window.addEventListener('keydown', (e) => {
  const at = e.target as HTMLElement
  const typing = at.matches('input, textarea, select')
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !typing && toast.get()?.action) {
    e.preventDefault()
    const { run } = toast.get()!.action!
    hush()
    run()
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || depth() || !document.querySelector('.dock')) return
  if (e.key === 'n') open({ name: 'write' })
  else if (e.key === '/') open({ name: 'find' })
  else return
  e.preventDefault()
})
