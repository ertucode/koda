import { describe, expect, it } from 'vitest'
import {
  buildSelectionRange,
  getMovementTarget,
  getPageMovementTarget,
  type SelectionGeometry,
} from './selectionGeometry'

const list: SelectionGeometry = { viewMode: 'list', columns: 1 }
const grid: SelectionGeometry = { viewMode: 'grid', columns: 4 }

describe('buildSelectionRange', () => {
  it('selects a contiguous range in list view', () => {
    expect([...buildSelectionRange(2, 5, 10, list)].sort((a, b) => a - b)).toEqual([2, 3, 4, 5])
  })

  it('selects a rectangle in grid view', () => {
    // Anchor at row 1 / col 1 (index 5), target at row 2 / col 2 (index 10) on a 4-column grid.
    expect([...buildSelectionRange(5, 10, 12, grid)].sort((a, b) => a - b)).toEqual([5, 6, 9, 10])
  })

  it('ignores indexes past the end of a partial last row', () => {
    // Grid with 10 items (rows of 4, 4, 2): rectangle from col 0 to col 3 of the last row.
    expect([...buildSelectionRange(8, 11, 10, grid)].sort((a, b) => a - b)).toEqual([8, 9])
  })
})

describe('getMovementTarget', () => {
  it('clamps at list boundaries instead of wrapping', () => {
    expect(getMovementTarget(0, 'up', 5, list)).toBe(0)
    expect(getMovementTarget(4, 'down', 5, list)).toBe(4)
  })

  it('moves by rows and preserves the column in grid view', () => {
    // 4 columns, cursor at index 6 (row 1, col 2).
    expect(getMovementTarget(6, 'down', 20, grid)).toBe(10)
    expect(getMovementTarget(6, 'up', 20, grid)).toBe(2)
  })

  it('does not wrap or leave the grid at its edges', () => {
    expect(getMovementTarget(1, 'up', 10, grid)).toBe(1)
    expect(getMovementTarget(8, 'down', 10, grid)).toBe(8)
    expect(getMovementTarget(0, 'left', 10, grid)).toBe(0)
    expect(getMovementTarget(9, 'right', 10, grid)).toBe(9)
  })

  it('moves to the last item when moving down into a partial last row', () => {
    // 10 items, 4 columns, cursor at row 1 col 3 (index 7). Row 2 only has col 0 and 1.
    expect(getMovementTarget(7, 'down', 10, grid)).toBe(9)
  })

  it('treats horizontal movement as a no-op in list view', () => {
    expect(getMovementTarget(3, 'left', 10, list)).toBeNull()
    expect(getMovementTarget(3, 'right', 10, list)).toBeNull()
  })
})

describe('getPageMovementTarget', () => {
  it('moves by viewport rows in grid view without wrapping', () => {
    expect(getPageMovementTarget(1, 'down', 20, grid, 2)).toBe(9)
    expect(getPageMovementTarget(9, 'up', 20, grid, 2)).toBe(1)
    expect(getPageMovementTarget(18, 'down', 20, grid, 2)).toBe(18)
  })

  it('moves by rows in list view and clamps to the list bounds', () => {
    expect(getPageMovementTarget(3, 'down', 10, list, 4)).toBe(7)
    expect(getPageMovementTarget(7, 'down', 10, list, 4)).toBe(9)
    expect(getPageMovementTarget(1, 'up', 10, list, 4)).toBe(0)
  })
})
