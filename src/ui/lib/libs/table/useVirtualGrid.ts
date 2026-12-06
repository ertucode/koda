import { useCallback, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'
import { computeGridColumnCount } from './gridGeometry'

export type VirtualGridRange = {
  columns: number
  startRow: number
  endRow: number
  totalRows: number
}

/** Enough rows for a typical window before the real viewport is measured. */
const DEFAULT_VIEWPORT_WIDTH = 1200
const DEFAULT_VIEWPORT_HEIGHT = 900

export function computeVirtualGridRange({
  count,
  columns,
  itemHeight,
  gap,
  padding,
  overscanRows,
  scrollTop,
  clientHeight,
}: {
  count: number
  columns: number
  itemHeight: number
  gap: number
  padding: number
  overscanRows: number
  scrollTop: number
  clientHeight: number
}): Pick<VirtualGridRange, 'startRow' | 'endRow' | 'totalRows'> {
  const totalRows = Math.ceil(count / columns)
  if (totalRows === 0) return { startRow: 0, endRow: 0, totalRows: 0 }

  const rowHeight = itemHeight + gap
  const visibleRows = Math.ceil(clientHeight / rowHeight) + 1
  const firstRow = Math.floor(Math.max(0, scrollTop - padding) / rowHeight)

  const startRow = Math.max(0, Math.min(firstRow - overscanRows, totalRows - 1))
  const endRow = Math.min(totalRows, Math.max(startRow + 1, firstRow + visibleRows + overscanRows))

  return { startRow, endRow, totalRows }
}

/**
 * Windowed range for a fixed-height, auto-fill grid. The scroll container keeps
 * its full scroll height through top/bottom spacers, while React only mounts the
 * visible rows plus overscan.
 */
export function useVirtualGrid<T extends HTMLElement>({
  count,
  minItemWidth,
  itemHeight,
  gap,
  padding,
  overscanRows,
  enabled = true,
  scrollRef,
}: {
  count: number
  minItemWidth: number
  itemHeight: number
  gap: number
  padding: number
  overscanRows: number
  enabled?: boolean
  scrollRef: RefObject<T | null>
}): VirtualGridRange {
  const [range, setRange] = useState<VirtualGridRange>(() => {
    const columns = computeGridColumnCount(DEFAULT_VIEWPORT_WIDTH - padding * 2, minItemWidth, gap)
    return {
      columns,
      ...computeVirtualGridRange({
        count,
        columns,
        itemHeight,
        gap,
        padding,
        overscanRows,
        scrollTop: 0,
        clientHeight: DEFAULT_VIEWPORT_HEIGHT,
      }),
    }
  })

  const update = useCallback(() => {
    if (!enabled) return

    const el = scrollRef.current
    if (!el) return

    // happy-dom has no layout; keep the initial estimate instead of collapsing
    // to the overscan-only window.
    if (el.clientHeight <= 0 || el.clientWidth <= 0) return

    const columns = computeGridColumnCount(el.clientWidth - padding * 2, minItemWidth, gap)
    const next = {
      columns,
      ...computeVirtualGridRange({
        count,
        columns,
        itemHeight,
        gap,
        padding,
        overscanRows,
        scrollTop: el.scrollTop,
        clientHeight: el.clientHeight,
      }),
    }

    setRange(prev =>
      prev.columns === next.columns &&
      prev.startRow === next.startRow &&
      prev.endRow === next.endRow &&
      prev.totalRows === next.totalRows
        ? prev
        : next
    )
  }, [count, enabled, gap, itemHeight, minItemWidth, overscanRows, padding, scrollRef])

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
