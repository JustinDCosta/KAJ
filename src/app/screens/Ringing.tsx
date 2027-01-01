import { useState } from 'react'
import { isAndroid, kaj } from '../native'
import { allow, mute, test, useRinging } from '../ringing'
import { useStore } from '../store'
import { back, open } from '../nav'
import { say } from '../toast'
import { Bar, Sheet } from '../parts/Sheet'
import { Toggle } from '../parts/controls'

export function Ringing() {
  return (
    <Sheet tone="field" label="Ringing">
      <Bar />
      <div className="head">
        <h1>Ringing</h1>
        {!isAndroid && <p>This is about this browser. Each of your devices has its own setting.</p>}
      </div>
      <div className="body stack">{isAndroid ? <Phone /> : <Browser />}</div>
    </Sheet>
  )
}

function Phone() {
  const r = useRinging()
  const allowed = r.notifications === 'granted'
  return (
    <>
      <div>
        <button
          type="button"
          className="item"
          onClick={() => (r.notifications === 'ask' ? void allow() : void kaj.openSettings({ page: 'notifications' }))}
        >
          <span>
            Notifications
            <small>{allowed ? 'Sound and vibration are set in Android.' : 'Without this KAJ stays silent.'}</small>
          </span>
          <span className="val">{allowed ? 'Allowed' : 'Allow'}</span>
        </button>
        <button type="button" className="item" onClick={() => void kaj.openSettings({ page: 'exact' })}>
          <span>
            Alarms on the minute
            <small>Android may hold reminders back for a while unless you allow this.</small>
          </span>
          <span className="val">{r.exact ? 'Allowed' : 'Allow'}</span>
        </button>
        <button type="button" className="item" onClick={() => void kaj.openSettings({ page: 'battery' })}>
          <span>
            Battery
            <small>Some phones stop apps to save power. If a reminder ever fails to ring, let KAJ run in the background here.</small>
          </span>
          <span className="val">{r.battery ? 'Fine' : 'Restricted'}</span>
        </button>
      </div>
      <Test text="Ring in 5 seconds" after="Lock the phone now to hear it from there." />
    </>
  )
}

function Browser() {
  const r = useRinging()
  const { account } = useStore()
  // iPads pretend to be Macs, but no Mac has a touch screen
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  if (r.notifications === 'unsupported')
    return (
      <>
        <p>
          {ios
            ? 'On an iPhone or iPad, KAJ can ring once it is on your home screen. Tap Share, then “Add to Home Screen”, and open it from there.'
            : 'This browser has no way to ring. KAJ still works here, and your other devices will ring.'}
        </p>
        {!r.muted && (
          <button
            type="button"
            className="btn line full"
            onClick={() => {
              mute(true)
              back()
            }}
          >
            It does not have to ring here
          </button>
        )}
      </>
    )
  return (
    <>
      <Toggle on={!r.muted} onChange={(on) => mute(!on)}>
        Ring in this browser
        <small>{account ? 'Works even when no KAJ tab is open, as long as the browser runs.' : 'Works while KAJ is open. With an account it also works when it is closed.'}</small>
      </Toggle>
      {!r.muted && r.notifications === 'ask' && (
        <button type="button" className="btn full" onClick={() => void allow()}>
          Allow notifications
        </button>
      )}
      {!r.muted && r.notifications === 'denied' && (
        <p>Notifications are blocked for this site. Open the site settings next to the address, allow notifications, and come back.</p>
      )}
      {!r.muted && r.notifications === 'granted' && <Test text="Ring now" after="It should appear in a moment." />}
      {!account && (
        <button type="button" className="btn line full" onClick={() => open({ name: 'auth', mode: 'up' })}>
          Create an account
        </button>
      )}
    </>
  )
}

function Test({ text, after }: { text: string; after: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="btn full"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        const sent = await test().catch(() => false)
        setBusy(false)
        say(sent ? after : 'That did not work. Check the connection and try again.')
      }}
    >
      {text}
    </button>
  )
}

