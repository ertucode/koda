/**
 * Number of columns CSS `repeat(auto-fill, minmax(minItemWidth, 1fr))`
 * produces for a given content width.
 */
export function computeGridColumnCount(availableWidth: number, minItemWidth: number, gap: number): number {
  if (!(availableWidth > 0)) return 1
  return Math.max(1, Math.floor((availableWidth + gap) / (minItemWidth + gap)))
}

/** Maps a viewport position onto a grid item index. */
export function findGridIndexAtPosition({
  container,
  clientX,
  clientY,
  columns,
  count,
  itemHeight,
  gap,
  padding,
}: {
  container: HTMLElement
  clientX: number
  clientY: number
  columns: number
  count: number
  itemHeight: number
  gap: number
  padding: number
}): number | null {
  if (count <= 0 || columns <= 0) return null

  const rect = container.getBoundingClientRect()
  const contentX = clientX - rect.left + container.scrollLeft - padding
  const contentY = clientY - rect.top + container.scrollTop - padding

  const contentWidth = Math.max(1, container.clientWidth - padding * 2)
  const itemWidth = Math.max(1, (contentWidth - (columns - 1) * gap) / columns)
  const col = Math.max(0, Math.min(columns - 1, Math.floor(contentX / (itemWidth + gap))))

  const totalRows = Math.ceil(count / columns)
  const row = Math.max(0, Math.min(totalRows - 1, Math.floor(contentY / (itemHeight + gap))))

  return Math.max(0, Math.min(count - 1, row * columns + col))
}
