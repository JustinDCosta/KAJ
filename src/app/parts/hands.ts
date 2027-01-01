// Gestures on a row: swipe right for done, left for later, hold (or drag with a mouse) to move it
import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { addDays, type Day } from '../../core/time'
import type { Band, Item } from '../../core/status'
import { haptic } from '../native'
import { signal } from '../signal'

export interface Carried {
  item: Item
  from: Band
  over: Band | null
  /** Day under the finger in the week band */
  day: Day | null
}
/** The row that is being dragged */
export const carried = signal<Carried | null>(null)
/** Position of the dragged row. Changes too often for React state. */
export const hand = { x: 0, y: 0, el: null as HTMLElement | null }

const HOLD = 380
const SLOP = 10
const EDGE = 90

export function followHand(): void {
  const { el, x, y } = hand
  if (!el) return
  const w = el.offsetWidth
  const left = Math.min(Math.max(8, x - w * 0.4), innerWidth - w - 8)
  el.style.transform = `translate(${left}px, ${Math.max(8, y - el.offsetHeight - 22)}px)`
}

/** What's at a point. The week band is split into its six days. */
function under(x: number, y: number, today: Day): { over: Band | null; day: Day | null } {
  const el = document.elementsFromPoint(x, y).find((e) => e instanceof HTMLElement && e.dataset.band) as HTMLElement | undefined
  const over = (el?.dataset.band as Band | undefined) ?? null
  if (over !== 'week') return { over, day: null }
  const n = Math.min(5, Math.max(0, Math.floor((x / innerWidth) * 6)))
  return { over, day: addDays(today, n + 1) }
}

interface Hands {
  item: Item
  band: Band
  today: Day
  onDone: () => void
  onLater: () => void
  onDrop: (c: Carried) => void
}

export function useHands(ref: RefObject<HTMLElement | null>, hands: Hands) {
  const latest = useRef(hands)
  latest.current = hands
  const g = useRef({ mode: '' as '' | 'down' | 'swipe' | 'carry', x: 0, y: 0, id: -1, touch: false, far: false })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const frame = useRef(0)

  // The page must not scroll while a row is dragged
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const hold = (e: TouchEvent) => {
      if (g.current.mode === 'carry' || g.current.mode === 'swipe') e.preventDefault()
    }
    el.addEventListener('touchmove', hold, { passive: false })
    return () => {
      el.removeEventListener('touchmove', hold)
      clearTimeout(timer.current)
      cancelAnimationFrame(frame.current)
    }
  }, [ref])

  const slide = (dx: number) => {
    const el = ref.current
    if (!el) return
    el.style.transition = dx ? 'none' : ''
    el.style.transform = dx ? `translateX(${dx}px)` : ''
    const box = el.parentElement!
    box.dataset.swipe = dx > 0 ? 'done' : dx < 0 ? 'later' : ''
    box.classList.toggle('go', g.current.far)
  }

  const creep = () => {
    const land = document.querySelector('.land')
    if (g.current.mode !== 'carry' || !land) return
    const box = land.getBoundingClientRect()
    const by = hand.y < box.top + EDGE ? hand.y - box.top - EDGE : hand.y > box.bottom - EDGE ? hand.y - box.bottom + EDGE : 0
    if (by) land.scrollBy(0, by / 7)
    frame.current = requestAnimationFrame(creep)
  }

  const pickUp = () => {
    const { item, band } = latest.current
    g.current.mode = 'carry'
    ref.current?.setPointerCapture(g.current.id)
    haptic('pick')
    carried.set({ item, from: band, over: band, day: null })
    requestAnimationFrame(followHand)
    frame.current = requestAnimationFrame(creep)
  }

  const reset = () => {
    clearTimeout(timer.current)
    cancelAnimationFrame(frame.current)
    g.current.mode = ''
    g.current.far = false
    slide(0)
  }

  /** Ignores the click after a swipe or drop */
  const swallow = () => {
    const stop = (e: Event) => {
      e.stopPropagation()
      e.preventDefault()
    }
    window.addEventListener('click', stop, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 60)
  }

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !e.isPrimary) return
      const touch = e.pointerType !== 'mouse'
      g.current = { mode: 'down', x: e.clientX, y: e.clientY, id: e.pointerId, touch, far: false }
      hand.x = e.clientX
      hand.y = e.clientY
      if (touch) timer.current = setTimeout(pickUp, HOLD)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = g.current
      if (!s.mode || e.pointerId !== s.id) return
      const dx = e.clientX - s.x
      const dy = e.clientY - s.y
      hand.x = e.clientX
      hand.y = e.clientY

      if (s.mode === 'down') {
        if (!s.touch) {
          if (Math.hypot(dx, dy) > SLOP) pickUp()
          return
        }
        if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.5) {
          clearTimeout(timer.current)
          s.mode = 'swipe'
          ref.current?.setPointerCapture(s.id)
        } else if (Math.hypot(dx, dy) > SLOP) reset()
        return
      }
      if (s.mode === 'swipe') {
        const far = Math.abs(dx) > Math.min(110, innerWidth * 0.27)
        if (far !== s.far) haptic('pick')
        s.far = far
        slide(dx)
        return
      }
      followHand()
      const c = carried.get()
      const next = under(hand.x, hand.y, latest.current.today)
      if (c && (next.over !== c.over || next.day !== c.day)) {
        haptic('tick')
        carried.set({ ...c, ...next })
      }
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const s = g.current
      if (e.pointerId !== s.id) return
      const dx = e.clientX - s.x
      const { mode, far } = s
      const c = carried.get()
      reset()
      if (mode === 'swipe') {
        swallow()
        if (far) (dx > 0 ? latest.current.onDone : latest.current.onLater)()
      } else if (mode === 'carry') {
        swallow()
        carried.set(null)
        if (c?.over) latest.current.onDrop(c)
      }
    },
    onPointerCancel(e: PointerEvent<HTMLElement>) {
      if (e.pointerId !== g.current.id) return
      reset()
      carried.set(null)
    },
    onContextMenu(e: { preventDefault(): void }) {
      if (g.current.touch) e.preventDefault()
    },
  }
}
