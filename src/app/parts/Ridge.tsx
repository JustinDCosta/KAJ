import type { CSSProperties } from 'react'
import { outline } from './ridges'

export function Ridge({ heights }: { heights: readonly number[] }) {
  const d = outline(heights)
  return (
    <svg className="ridge" viewBox="0 0 400 48" preserveAspectRatio="none" aria-hidden="true">
      {/* Also set in CSS, so browsers that support it can animate it */}
      <path d={d} style={{ d: `path("${d}")` } as CSSProperties} />
    </svg>
  )
}
