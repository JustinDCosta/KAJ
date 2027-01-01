import { useState, type ReactNode } from 'react'
import { sayClock, WEEKDAYS } from '../../core/describe'
import type { Prefs } from '../../core/model'
import { logOut } from '../account'
import { useVoice } from '../clock'
import { exportAll } from '../files'
import { site } from '../links'
import { isAndroid, kaj } from '../native'
import { home, open, type Screen } from '../nav'
import { phone } from '../phone'
import { useRinging } from '../ringing'
import { setPrefs, startOver, useStore } from '../store'
import { useSyncStatus } from '../sync'
import { say } from '../toast'
import { Bar, Sheet } from '../parts/Sheet'
import { Seg, SelectRow, TimeField, Toggle } from '../parts/controls'

const Go = ({ to, children, value }: { to: Screen; children: ReactNode; value?: string }) => (
  <button type="button" className="item" onClick={() => open(to)}>
    <span>{children}</span>
    {value && <span className="val">{value}</span>}
  </button>
)

export function Settings() {
  const { account, prefs } = useStore()
  const voice = useVoice()
  const ringing = useRinging()
  const { lock, canLock, version } = phone.use()

  const time = (key: 'morning' | 'evening' | 'quietFrom' | 'quietTo', label: string, hint?: string) => (
    <TimeField className="item" label={label} value={prefs[key]} onChange={(v) => v && setPrefs({ [key]: v })}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="val">{sayClock(prefs[key], voice.h12)}</span>
    </TimeField>
  )

  return (
    <Sheet tone="air" label="Settings">
      <Bar />
      <div className="head">
        <h1>Settings</h1>
      </div>
      <div className="body">
        {account ? <Account email={account.email} /> : <Guest />}

        <section className="group">
          <h2>Ringing</h2>
          <Go to={{ name: 'ringing' }} value={ringing.problem ? 'Needs a look' : ringing.muted ? 'Off here' : 'On'}>
            {isAndroid ? 'This phone' : 'This browser'}
            {ringing.problem && <small>{ringing.problem}</small>}
          </Go>
          {time('morning', 'Morning nudge', 'For things without a set time')}
          {time('evening', 'Evening nudge', 'On the last day, if it is still open')}
          {time('quietFrom', 'Quiet from')}
          {time('quietTo', 'Quiet until', 'Only times you set yourself ring in between')}
          <SelectRow
            label="Keep ringing every"
            value={String(prefs.insistEvery)}
            options={[3, 5, 10, 15, 20, 30].map((n) => [String(n), `${n} minutes`] as const)}
            onChange={(v) => setPrefs({ insistEvery: +v })}
          >
            “Keep ringing” rings every
          </SelectRow>
        </section>

        <section className="group">
          <h2>Look</h2>
          <div className="pair">
            <Seg<Prefs['theme']>
              label="Colours"
              value={prefs.theme}
              options={[
                ['auto', 'Like the system'],
                ['light', 'Day'],
                ['dark', 'Night'],
              ]}
              onChange={(theme) => setPrefs({ theme })}
            />
            <Seg<Prefs['clock']>
              label="Clock"
              value={prefs.clock}
              options={[
                ['auto', 'Like the system'],
                ['24', '18:30'],
                ['12', '6:30 pm'],
              ]}
              onChange={(clock) => setPrefs({ clock })}
            />
          </div>
          <SelectRow
            label="Week starts on"
            value={String(prefs.weekStart)}
            options={WEEKDAYS.map((d, i) => [String(i + 1), d] as const)}
            onChange={(v) => setPrefs({ weekStart: +v })}
          >
            Week starts on
          </SelectRow>
          {isAndroid && canLock && (
            <Toggle
              on={lock}
              onChange={async (on) => {
                const now = await kaj.setLock({ on }).catch(() => ({ lock }))
                phone.set({ ...phone.get(), lock: now.lock })
              }}
            >
              Lock KAJ
              <small>Ask for your fingerprint, face or PIN when it opens.</small>
            </Toggle>
          )}
          {isAndroid && (
            <button
              type="button"
              className="item"
              onClick={async () => {
                const { shown } = await kaj.pinWidget().catch(() => ({ shown: false }))
                if (!shown) say('Hold an empty spot on your home screen and choose Widgets.')
              }}
            >
              <span>
                Add the widget
                <small>Shows your next reminders on the home screen.</small>
              </span>
            </button>
          )}
        </section>

        <section className="group">
          <h2>Your data</h2>
          <button type="button" className="item" onClick={() => void exportAll()}>
            <span>
              Save a copy
              <small>All reminders and history in one file.</small>
            </span>
          </button>
          {account ? <Go to={{ name: 'leave' }}>Delete account</Go> : <Wipe />}
        </section>

        <section className="group">
          <h2>About</h2>
          <a className="item" href={site('privacy')} target="_blank" rel="noreferrer">
            <span>Privacy policy</span>
          </a>
          <a className="item" href={site('terms')} target="_blank" rel="noreferrer">
            <span>Terms</span>
          </a>
          <Go to={{ name: 'licences' }}>Open source</Go>
          <a className="item" href={`mailto:${import.meta.env.VITE_CONTACT}`}>
            <span>
              Write to us
              <small>{import.meta.env.VITE_CONTACT}</small>
            </span>
          </a>
          <p className="small">KAJ {version}</p>
        </section>
      </div>
    </Sheet>
  )
}

function Guest() {
  return (
    <section className="group">
      <h2>Only on this device</h2>
      <p>Your reminders are stored here and nowhere else. With an account they follow you to your other devices, and you get them back if this one breaks.</p>
      <div className="acts">
        <button type="button" className="btn" onClick={() => open({ name: 'auth', mode: 'up' })}>
          Create account
        </button>
        <button type="button" className="btn line" onClick={() => open({ name: 'auth', mode: 'in' })}>
          Log in
        </button>
      </div>
    </section>
  )
}

const SYNC = { idle: 'Everything is synced', working: 'Syncing…', offline: 'Offline', error: 'Cannot sync right now' }

function Account({ email }: { email: string }) {
  const sync = useSyncStatus()
  const [busy, setBusy] = useState(false)
  const [stuck, setStuck] = useState(false)
  return (
    <section className="group">
      <h2>{email}</h2>
      <p role="status">{SYNC[sync]}</p>
      <Go to={{ name: 'devices' }}>Devices</Go>
      <Go to={{ name: 'password' }}>Change password</Go>
      <Go to={{ name: 'newkey' }}>New recovery key</Go>
      <button
        type="button"
        className="item"
        disabled={busy}
        onBlur={() => setStuck(false)}
        onClick={async () => {
          setBusy(true)
          const out = await logOut(stuck)
          setBusy(false)
          setStuck(!out)
          if (!out) return
          home()
          say('Logged out. Nothing is left on this device.')
        }}
      >
        <span>
          {busy ? 'Logging out…' : stuck ? 'Log out anyway' : 'Log out'}
          {stuck && <small>Your last changes have not reached the server. They would be lost.</small>}
        </span>
      </button>
    </section>
  )
}

/** Deletes everything, for people without an account */
function Wipe() {
  const [sure, setSure] = useState(false)
  return (
    <button
      type="button"
      className="item"
      onBlur={() => setSure(false)}
      onClick={async () => {
        if (!sure) return setSure(true)
        await startOver()
        home()
      }}
    >
      <span>
        {sure ? 'Press again to delete all of it' : 'Delete everything'}
        <small>{sure ? 'There is no copy anywhere else.' : 'Starts KAJ fresh on this device.'}</small>
      </span>
    </button>
  )
}
