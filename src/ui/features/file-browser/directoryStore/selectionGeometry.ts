import { DirectoryViewMode } from './DirectoryBase'

export type MovementDirection = 'up' | 'down' | 'left' | 'right'

export type SelectionGeometry = {
  viewMode: DirectoryViewMode
  columns: number
}

export function clampSelectionIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return Math.max(0, Math.min(count - 1, index))
}

/**
 * Builds the indexes in a selection range between two endpoints.
 * List view selects a contiguous run; grid view selects a rectangle.
 */
export function buildSelectionRange(
  anchor: number,
  target: number,
  count: number,
  geometry: SelectionGeometry
): Set<number> {
  const result = new Set<number>()
  if (count <= 0) return result

  const start = clampSelectionIndex(anchor, count)
  const end = clampSelectionIndex(target, count)

  if (geometry.viewMode === 'grid' && geometry.columns > 0) {
    const startRow = Math.floor(start / geometry.columns)
    const startCol = start % geometry.columns
    const endRow = Math.floor(end / geometry.columns)
    const endCol = end % geometry.columns

    const minRow = Math.min(startRow, endRow)
    const maxRow = Math.max(startRow, endRow)
    const minCol = Math.min(startCol, endCol)
    const maxCol = Math.max(startCol, endCol)

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const index = row * geometry.columns + col
        if (index < count) result.add(index)
      }
    }
    return result
  }

  const min = Math.min(start, end)
  const max = Math.max(start, end)
  for (let i = min; i <= max; i++) result.add(i)
  return result
}

function moveGridRows(
  current: number,
  deltaRows: number,
  count: number,
  columns: number
): number {
  const index = clampSelectionIndex(current, count)
  const row = Math.floor(index / columns)
  const col = index % columns
  const lastRow = Math.floor((count - 1) / columns)
  const targetRow = Math.max(0, Math.min(lastRow, row + deltaRows))
  if (targetRow === row) return index

  const lastRowLastCol = (count - 1) % columns
  const targetCol = targetRow === lastRow ? Math.min(col, lastRowLastCol) : col
  const target = targetRow * columns + targetCol
  return target < count ? target : index
}

/**
 * Returns the target index for a single-step cursor movement. Returns null when
 * the movement is not meaningful for the current view (e.g. horizontal movement
 * in a single-column list).
 */
export function getMovementTarget(
  current: number,
  direction: MovementDirection,
  count: number,
  geometry: SelectionGeometry
): number | null {
  if (count <= 0) return null

  const index = clampSelectionIndex(current, count)
  const isVertical = direction === 'up' || direction === 'down'
  const delta = direction === 'up' || direction === 'left' ? -1 : 1

  if (geometry.viewMode === 'grid' && geometry.columns > 0) {
    if (isVertical) {
      return moveGridRows(index, delta, count, geometry.columns)
    }
    return clampSelectionIndex(index + delta, count)
  }

  if (!isVertical) return null
  return clampSelectionIndex(index + delta, count)
}

/** Moves the cursor by a number of viewport rows (page up/down), without wrapping. */
export function getPageMovementTarget(
  current: number,
  direction: 'up' | 'down',
  count: number,
  geometry: SelectionGeometry,
  visibleRows: number
): number | null {
  if (count <= 0) return null

  const index = clampSelectionIndex(current, count)
  const rows = Math.max(1, visibleRows)
  const deltaRows = (direction === 'down' ? 1 : -1) * rows

  if (geometry.viewMode === 'grid' && geometry.columns > 0) {
    return moveGridRows(index, deltaRows, count, geometry.columns)
  }

  const target = index + deltaRows
  if (target < 0) return 0
  if (target >= count) return count - 1
  return target
}
