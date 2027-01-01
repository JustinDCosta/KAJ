import type { ReactNode } from 'react'
import type { Clock, Day } from '../../core/time'
import { haptic } from '../native'
import { Icon } from './Icon'

/** Opens the system picker. Not every browser does that when an invisible field is clicked. */
const pick = (e: { currentTarget: HTMLInputElement }) => {
  try {
    e.currentTarget.showPicker()
  } catch {
    // Older browsers open it on their own
  }
}

interface SegProps<T extends string> {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}
export function Seg<T extends string>({ label, value, options, onChange }: SegProps<T>) {
  const move = (by: number) => {
    const i = options.findIndex(([v]) => v === value)
    onChange(options[(i + by + options.length) % options.length]![0])
  }
  return (
    <div
      className="seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
        if (!by) return
        e.preventDefault()
        move(by)
        const group = e.currentTarget
        requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked=true]')?.focus())
      }}
    >
      {options.map(([v, name]) => (
        <button
          type="button"
          key={v}
          role="radio"
          aria-checked={v === value}
          tabIndex={v === value ? 0 : -1}
          onClick={() => {
            haptic('pick')
            onChange(v)
          }}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

interface StepProps {
  label: string
  value: number
  min?: number
  max: number
  text: string
  onChange: (value: number) => void
}
export function Step({ label, value, min = 1, max, text, onChange }: StepProps) {
  const go = (by: number) => {
    haptic('pick')
    onChange(Math.min(max, Math.max(min, value + by)))
  }
  return (
    <div className="step" role="group" aria-label={label}>
      <button type="button" aria-label="Less" disabled={value <= min} onClick={() => go(-1)}>
        <Icon name="minus" />
      </button>
      <output aria-live="polite">{text}</output>
      <button type="button" aria-label="More" disabled={value >= max} onClick={() => go(1)}>
        <Icon name="plus" />
      </button>
    </div>
  )
}

interface ToggleProps {
  on: boolean
  onChange: (on: boolean) => void
  children: ReactNode
}
export const Toggle = ({ on, onChange, children }: ToggleProps) => (
  <button
    type="button"
    className="item"
    role="switch"
    aria-checked={on}
    onClick={() => {
      haptic('pick')
      onChange(!on)
    }}
  >
    <span>{children}</span>
    <span className="switch">
      <i />
    </span>
  </button>
)

interface PadProps {
  on: boolean
  label: string
  className?: string
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}
export const Pad = ({ on, label, className = '', disabled, onPress, children }: PadProps) => (
  <button
    type="button"
    className={`pad ${on ? 'on' : ''} ${className}`}
    aria-pressed={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => {
      haptic('pick')
      onPress()
    }}
  >
    {children}
  </button>
)

interface TimeProps {
  label: string
  value: Clock
  onChange: (value: Clock | '') => void
  className: string
  children: ReactNode
}
/** Button with the system's time picker */
export const TimeField = ({ label, value, onChange, className, children }: TimeProps) => (
  <label className={`picker ${className}`}>
    {children}
    <input
      className="over"
      type="time"
      aria-label={label}
      value={value}
      onClick={pick}
      onChange={(e) => onChange(e.target.value.slice(0, 5))}
    />
  </label>
)

interface DateProps {
  label: string
  value: Day | ''
  min?: Day
  onChange: (value: Day | '') => void
  className: string
  children: ReactNode
}
export const DateField = ({ label, value, min, onChange, className, children }: DateProps) => (
  <label className={`picker ${className}`}>
    {children}
    <input
      className="over"
      type="date"
      aria-label={label}
      value={value}
      min={min}
      max="2200-12-31"
      onClick={pick}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
)

interface SelectProps {
  label: string
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (value: string) => void
  children: ReactNode
}
export const SelectRow = ({ label, value, options, onChange, children }: SelectProps) => (
  <label className="item picker">
    <span>{children}</span>
    <span className="val">{options.find(([v]) => v === value)?.[1]}</span>
    <select className="over" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, name]) => (
        <option key={v} value={v}>
          {name}
        </option>
      ))}
    </select>
  </label>
)
