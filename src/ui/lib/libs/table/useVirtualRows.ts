import { useCallback, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

export type VirtualRange = {
  start: number
  end: number
}

/** Enough rows for a typical window before the real viewport is measured. */
const DEFAULT_VIEWPORT_HEIGHT = 900

export function computeVirtualRange({
  count,
  rowHeight,
  headerHeight,
  overscan,
  scrollTop,
  clientHeight,
}: {
  count: number
  rowHeight: number
  headerHeight: number
  overscan: number
  scrollTop: number
  clientHeight: number
}): VirtualRange {
  if (count === 0) return { start: 0, end: 0 }

  const visibleCount = Math.ceil(clientHeight / rowHeight)
  const firstVisible = Math.floor(Math.max(0, scrollTop - headerHeight) / rowHeight)
  const start = Math.max(0, Math.min(firstVisible - overscan, count - 1))
  const end = Math.min(count, Math.max(start + 1, firstVisible + visibleCount + overscan + 1))

  return { start, end }
}

/**
 * Windowed range for a fixed-height list. The scroll container keeps its full
 * scroll height through spacer rows, while React only mounts the visible rows
 * plus a small overscan buffer.
 */
export function useVirtualRows<T extends HTMLElement>({
  count,
  rowHeight,
  headerHeight,
  overscan,
  enabled = true,
  scrollRef,
}: {
  count: number
  rowHeight: number
  headerHeight: number
  overscan: number
  enabled?: boolean
  scrollRef: RefObject<T | null>
}): VirtualRange {
  const [range, setRange] = useState<VirtualRange>(() => ({
    start: 0,
    end: Math.min(count, Math.ceil(DEFAULT_VIEWPORT_HEIGHT / rowHeight) + overscan * 2 + 1),
  }))

  const update = useCallback(() => {
    if (!enabled) return

    const el = scrollRef.current
    if (!el) return

    // happy-dom has no layout; keep the initial estimate instead of collapsing
    // to the overscan-only window.
    if (el.clientHeight <= 0) return

    const next = computeVirtualRange({
      count,
      rowHeight,
      headerHeight,
      overscan,
      scrollTop: el.scrollTop,
      clientHeight: el.clientHeight,
    })

    setRange(prev => (prev.start === next.start && prev.end === next.end ? prev : next))
  }, [count, enabled, headerHeight, overscan, rowHeight, scrollRef])

  useLayoutEffect(() => {
    if (!enabled) return

    update()

    const el = scrollRef.current
    if (!el) return

    el.addEventListener('scroll', update, { passive: true })

    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update)
      observer.observe(el)
    }

    return () => {
      el.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [enabled, update, scrollRef])

  return range
}
