import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { restoreSession } from './account'
import { startLock } from './lock'
import { isAndroid, kaj } from './native'
import { open, show, whenIn } from './nav'
import { phone, startPhone } from './phone'
import { check } from './ringing'
import { getState, load } from './store'
import { startSync } from './sync'
import { startTheme } from './theme'
import { startWorker } from './worker'

startTheme()
createRoot(document.getElementById('root')!).render(<App />)

await load()
await startPhone()
startLock(() => phone.get().lock)
// There may be a key from the old phone
if (isAndroid && !getState().account && !getState().guest) await restoreSession()
startSync()
if (isAndroid) void kaj.ready()
else {
  startWorker()
  void check()
  arrive()
}

/** Handles links from notifications, shortcuts and the share menu */
function arrive(): void {
  const q = new URLSearchParams(location.search)
  if (!q.size) return
  history.replaceState(null, '', location.pathname)
  const text = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join(' ').slice(0, 300)
  whenIn(() => {
    if (!show(q.get('show')) && (q.has('add') || text)) open({ name: 'write', text })
  })
}
