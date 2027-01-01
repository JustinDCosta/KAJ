import { signal } from './signal'

export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

export const toast = signal<Toast | null>(null)
let next = 1
let timer: ReturnType<typeof setTimeout> | undefined

export function say(text: string, action?: Toast['action']): void {
  clearTimeout(timer)
  toast.set({ id: next++, text, action })
  timer = setTimeout(hush, action ? 7000 : 3500)
}
export function hush(): void {
  clearTimeout(timer)
  toast.set(null)
}
export const sayUndo = (text: string, undo: () => void): void => say(text, { label: 'Undo', run: undo })
