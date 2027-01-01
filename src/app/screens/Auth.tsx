import { useState } from 'react'
import { logIn, MIN_PASSWORD, passwordProblem, recover, signUp, suggestPassword } from '../account'
import { back, swap } from '../nav'
import { say } from '../toast'
import { check } from '../ringing'
import { saveFile } from '../files'
import { site } from '../links'
import { Bar, Sheet } from '../parts/Sheet'
import { Field, Problem, Trouble, useTask } from '../parts/forms'

type Mode = 'up' | 'in' | 'recover'
const HEAD: Record<Mode, { title: string; text: string; button: string }> = {
  up: { title: 'Create an account', text: 'Your reminders then show up on every phone and computer you log in on.', button: 'Create account' },
  in: { title: 'Log in', text: '', button: 'Log in' },
  recover: { title: 'New password', text: 'Use the recovery key you saved when you created your account.', button: 'Set new password' },
}

export function Auth({ mode: first }: { mode: Mode }) {
  const [mode, setMode] = useState(first)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [recovery, setRecovery] = useState('')
  const task = useTask()
  const { title, text, button } = HEAD[mode]
  const fresh = mode !== 'in'

  const go = () =>
    task.run(async () => {
      const address = email.trim().toLowerCase()
      if (!/^\S+@\S+\.\S+$/.test(address)) throw new Problem('Write your whole email address.')
      if (fresh) {
        const problem = await passwordProblem(password, address)
        if (problem) throw new Problem(problem)
      }
      if (mode === 'in') {
        await logIn(address, password)
        say('Logged in')
        back()
      } else {
        const key = mode === 'up' ? await signUp(address, password) : await recover(address, recovery, password)
        swap({ name: 'key', value: key, fresh: mode === 'up' })
      }
      void check()
    })

  return (
    <Sheet tone="air" label={title}>
      <Bar />
      <div className="head">
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      <form
        className="body stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void go()
        }}
      >
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          data-focus=""
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          hint={mode === 'up' ? 'Only used as your login name. KAJ sends no mail.' : undefined}
        />
        {mode === 'recover' && (
          <Field
            label="Recovery key"
            name="recovery-key"
            autoComplete="off"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value.toUpperCase())}
            placeholder="ABCD-EFGH-…"
          />
        )}
        <Field
          key={fresh ? 'new' : 'old'}
          secret
          label={mode === 'recover' ? 'New password' : 'Password'}
          name="password"
          autoComplete={fresh ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={fresh ? `At least ${MIN_PASSWORD} characters. It never leaves this device.` : undefined}
        />
        {fresh && (
          <div>
            <button type="button" className="text" onClick={() => setPassword(suggestPassword())}>
              Make a strong one for me
            </button>
          </div>
        )}
        <Trouble text={task.error} />
        <button type="submit" className="btn full" disabled={task.busy || !email || !password || (mode === 'recover' && !recovery)}>
          {task.busy ? 'One moment…' : button}
        </button>
        {mode === 'up' && (
          <p className="small">
            By creating an account you agree to the <a href={site('terms')} target="_blank" rel="noreferrer">
              terms
            </a> and the{' '}
            <a href={site('privacy')} target="_blank" rel="noreferrer">
              privacy policy
            </a>.
          </p>
        )}
        <div className="ways">
          {mode !== 'in' && (
            <button type="button" className="text" onClick={() => setMode('in')}>
              I have an account
            </button>
          )}
          {mode !== 'up' && (
            <button type="button" className="text" onClick={() => setMode('up')}>
              Create an account
            </button>
          )}
          {mode === 'in' && (
            <button type="button" className="text" onClick={() => setMode('recover')}>
              I forgot my password
            </button>
          )}
        </div>
      </form>
    </Sheet>
  )
}

/** Shows the recovery key once */
export function Key({ value, fresh }: { value: string; fresh: boolean }) {
  const [kept, setKept] = useState(false)
  return (
    <Sheet label="Recovery key">
      <div className="head first">
        <h1>Keep this key</h1>
        <p>
          If you ever forget your password, this key is the only way back in. Nobody at KAJ can reset it for you.
          {!fresh && ' The old key no longer works.'}
        </p>
      </div>
      <div className="body stack">
        <p className="keybox">{value}</p>
        <div className="acts">
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await navigator.clipboard.writeText(value)
              setKept(true)
              say('Copied. Put it in your password manager.')
            }}
          >
            Copy
          </button>
          <button
            type="button"
            className="btn line"
            onClick={async () => {
              await saveFile('kaj-recovery-key.txt', `KAJ recovery key\n\n${value}\n\nUse it to set a new password if you forget yours.\n`)
              setKept(true)
            }}
          >
            Save as a file
          </button>
        </div>
        <p className="small">It is shown only now. You can make a new one in Settings while you are logged in.</p>
      </div>
      <div className="foot">
        <button type="button" className={`btn ${kept ? '' : 'line'}`} onClick={back}>
          {kept ? 'Continue' : 'I wrote it down'}
        </button>
      </div>
    </Sheet>
  )
}
