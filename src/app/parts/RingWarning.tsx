import { open } from '../nav'
import { useRinging } from '../ringing'
import { useStore } from '../store'

/** Warning on the home screen if KAJ can't ring */
export function RingWarning() {
  const { reminders } = useStore()
  const ringing = useRinging()
  if (!reminders.length || !ringing.problem) return null
  return (
    <button type="button" className="warn" onClick={() => open({ name: 'ringing' })}>
      <span>{ringing.problem}</span>
      <b>Fix</b>
    </button>
  )
}
