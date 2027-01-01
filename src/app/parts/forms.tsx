import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { explain } from '../account'
import { Icon } from './Icon'

/** An error message for the user */
export class Problem extends Error {}

/** Runs something that can fail and keeps its state */
export function useTask() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(e instanceof Problem ? e.message : explain(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: ReactNode
  /** Password field that can show the password */
  secret?: boolean
}

export function Field({ label, hint, secret, ...input }: FieldProps) {
  const [shown, show] = useState(false)
  const id = useId()
  return (
    <div className="input">
      <label htmlFor={id}>{label}</label>
      <span className="box">
        <input {...input} id={id} aria-describedby={hint ? `${id}-hint` : undefined} type={secret ? (shown ? 'text' : 'password') : input.type} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        {secret && (
          <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => show(!shown)}>
            <Icon name={shown ? 'eye' : 'shut'} />
          </button>
        )}
      </span>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  )
}

export const Trouble = ({ text }: { text: string }) =>
  text ? (
    <p className="error" role="alert">
      {text}
    </p>
  ) : null
