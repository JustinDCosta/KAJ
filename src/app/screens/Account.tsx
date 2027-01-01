// Pages of the account settings
import { useEffect, useState } from 'react'
import {
  changePassword,
  deleteAccount,
  endSession,
  explain,
  MIN_PASSWORD,
  passwordProblem,
  renewRecoveryKey,
  sessions,
  suggestPassword,
  type SessionInfo,
} from '../account'
import { sayAgo } from '../../core/describe'
import { useStore } from '../store'
import { back, home, swap } from '../nav'
import { say } from '../toast'
import { Bar, Sheet } from '../parts/Sheet'
import { Field, Problem, Trouble, useTask } from '../parts/forms'

export function Devices() {
  const [list, setList] = useState<SessionInfo[] | null>(null)
  const task = useTask()
  const refresh = () => task.run(async () => setList(await sessions()))
  useEffect(() => void refresh(), [])
  return (
    <Sheet tone="air" label="Devices">
      <Bar />
      <div className="head">
        <h1>Devices</h1>
        <p>Everywhere you are logged in. Log out whatever you do not know or no longer have.</p>
      </div>
      <div className="body">
        <Trouble text={task.error} />
        {!list && !task.error && <p>Loading…</p>}
        <ul>
          {list?.map((s) => (
            <li className="item" key={s.id}>
              <span>
                {s.label}
                <small>{s.current ? 'This device' : `Last used ${sayAgo(Date.now() - s.seen)}`}</small>
              </span>
              {!s.current && (
                <button
                  type="button"
                  className="text"
                  aria-label={`Log out ${s.label}`}
                  onClick={() =>
                    task.run(async () => {
                      await endSession(s.id)
                      setList(list.filter((x) => x.id !== s.id))
                    })
                  }
                >
                  Log out
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  )
}

export function Password() {
  const { account } = useStore()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const task = useTask()
  return (
    <Sheet tone="air" label="Change password">
      <Bar />
      <div className="head">
        <h1>Change password</h1>
        <p>Every other device is logged out when you do this.</p>
      </div>
      <form
        className="body stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void task.run(async () => {
            const problem = await passwordProblem(next, account?.email ?? '')
            if (problem) throw new Problem(problem)
            await wrong(changePassword(current, next))
            say('Password changed')
            back()
          })
        }}
      >
        <input type="text" name="email" autoComplete="username" value={account?.email ?? ''} readOnly hidden />
        <Field secret label="Current password" name="current" autoComplete="current-password" data-focus="" value={current} onChange={(e) => setCurrent(e.target.value)} />
        <Field
          secret
          label="New password"
          name="next"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          hint={`At least ${MIN_PASSWORD} characters.`}
        />
        <div>
          <button type="button" className="text" onClick={() => setNext(suggestPassword())}>
            Make a strong one for me
          </button>
        </div>
        <Trouble text={task.error} />
        <button type="submit" className="btn full" disabled={task.busy || !current || !next}>
          {task.busy ? 'One moment…' : 'Change password'}
        </button>
      </form>
    </Sheet>
  )
}

export function NewKey() {
  const [password, setPassword] = useState('')
  const task = useTask()
  return (
    <Sheet tone="air" label="New recovery key">
      <Bar />
      <div className="head">
        <h1>New recovery key</h1>
        <p>For when you lost the old one, or someone else saw it. The old one stops working.</p>
      </div>
      <form
        className="body stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void task.run(async () => swap({ name: 'key', value: await wrong(renewRecoveryKey(password)), fresh: false }))
        }}
      >
        <Field secret label="Password" name="password" autoComplete="current-password" data-focus="" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Trouble text={task.error} />
        <button type="submit" className="btn full" disabled={task.busy || !password}>
          {task.busy ? 'One moment…' : 'Make a new key'}
        </button>
      </form>
    </Sheet>
  )
}

export function Leave() {
  const { reminders } = useStore()
  const [password, setPassword] = useState('')
  const task = useTask()
  return (
    <Sheet tone="air" label="Delete account">
      <Bar />
      <div className="head">
        <h1>Delete account</h1>
        <p>
          This deletes your account, {reminders.length === 1 ? 'your reminder' : `all ${reminders.length} reminders`} and your history, here and on the server. It cannot be undone. Save a copy of your data first if you
          might want it.
        </p>
      </div>
      <form
        className="body stack"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          void task.run(async () => {
            await wrong(deleteAccount(password))
            home()
            say('Your account is gone')
          })
        }}
      >
        <Field secret label="Password" name="password" autoComplete="current-password" data-focus="" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Trouble text={task.error} />
        <button type="submit" className="btn danger full" disabled={task.busy || !password}>
          {task.busy ? 'One moment…' : 'Delete everything'}
        </button>
      </form>
    </Sheet>
  )
}

/** The only thing that can be wrong here is the password */
async function wrong<T>(job: Promise<T>): Promise<T> {
  try {
    return await job
  } catch (e) {
    if (e instanceof Error && e.message === 'no-match') throw new Problem('That is not your current password.')
    throw new Problem(explain(e))
  }
}
