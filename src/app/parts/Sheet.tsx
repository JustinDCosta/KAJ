import { createContext, useContext, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { back, type Entry } from '../nav'
import { Icon } from './Icon'

export type Tone = 'ground' | 'air' | 'grass' | 'field'
export const EntryContext = createContext<Entry | null>(null)

interface Props {
  /** A full page or a short menu at the bottom */
  kind?: 'page' | 'pop'
  tone?: Tone
  label: string
  children: ReactNode
}

/** A page above the home screen. <dialog> keeps the focus inside and closes on Escape. */
export function Sheet({ kind = 'page', tone = 'ground', label, children }: Props) {
  const entry = useContext(EntryContext)
  const ref = useRef<HTMLDialogElement>(null)
  const closing = entry?.closing ?? false

  // Before the first paint, otherwise phones don't open the keyboard
  useLayoutEffect(() => {
    const el = ref.current!
    if (closing) el.close()
    else if (!el.open) {
      el.showModal()
      el.querySelector<HTMLElement>('[data-focus]')?.focus()
    }
  }, [closing])

  const outside = (e: PointerEvent<HTMLDialogElement>) => {
    if (e.target !== e.currentTarget) return
    const box = e.currentTarget.getBoundingClientRect()
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) back()
  }

  return (
    <dialog
      ref={ref}
      className={`${kind} ${tone}`}
      data-tone={tone}
      aria-label={label}
      onPointerDown={outside}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        back()
      }}
      onClose={(e) => {
        // Some browsers close the dialog without a cancel event
        if (e.target === e.currentTarget && !closing) back()
      }}
    >
      {children}
    </dialog>
  )
}

export const Bar = ({ children, close }: { children?: ReactNode; close?: boolean }) => (
  <div className="bar">
    <button type="button" onClick={back} aria-label={close ? 'Close' : 'Back'}>
      <Icon name={close ? 'close' : 'back'} />
    </button>
    {children}
  </div>
)
