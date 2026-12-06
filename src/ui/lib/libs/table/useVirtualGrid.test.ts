import { describe, expect, it } from 'vitest'
import { computeVirtualGridRange } from './useVirtualGrid'
import { computeGridColumnCount, findGridIndexAtPosition } from './gridGeometry'

const base = {
  itemHeight: 144,
  gap: 12,
  padding: 16,
  overscanRows: 3,
  clientHeight: 800,
}

describe('computeGridColumnCount', () => {
  it('matches auto-fill column math', () => {
    expect(computeGridColumnCount(1168, 200, 12)).toBe(5)
    expect(computeGridColumnCount(600, 200, 12)).toBe(2)
    expect(computeGridColumnCount(100, 200, 12)).toBe(1)
    expect(computeGridColumnCount(0, 200, 12)).toBe(1)
  })
})

describe('computeVirtualGridRange', () => {
  it('starts at the top of the grid', () => {
    expect(computeVirtualGridRange({ ...base, count: 1_000, columns: 5, scrollTop: 0 })).toEqual({
      startRow: 0,
      endRow: 10,
      totalRows: 200,
    })
  })

  it('moves whole rows with the scroll position', () => {
    const scrollTop = base.padding + 10 * (base.itemHeight + base.gap)
    expect(computeVirtualGridRange({ ...base, count: 1_000, columns: 5, scrollTop })).toEqual({
      startRow: 7,
      endRow: 20,
      totalRows: 200,
    })
  })

  it('clamps to the end of the grid', () => {
    expect(computeVirtualGridRange({ ...base, count: 20, columns: 5, scrollTop: 10_000 })).toEqual({
      startRow: 3,
      endRow: 4,
      totalRows: 4,
    })
  })

  it('handles an empty grid', () => {
    expect(computeVirtualGridRange({ ...base, count: 0, columns: 5, scrollTop: 0 })).toEqual({
      startRow: 0,
      endRow: 0,
      totalRows: 0,
    })
  })
})

function fakeContainer({ scrollTop = 0, scrollLeft = 0 } = {}) {
  return {
    clientWidth: 1200,
    scrollTop,
    scrollLeft,
    getBoundingClientRect: () => ({ top: 0, left: 0 }) as DOMRect,
  } as unknown as HTMLElement
}

const hitTest = {
  columns: 5,
  count: 1_000,
  itemHeight: 144,
  gap: 12,
  padding: 16,
}

describe('findGridIndexAtPosition', () => {
  it('maps the first cell', () => {
    expect(
      findGridIndexAtPosition({ ...hitTest, container: fakeContainer(), clientX: 26, clientY: 26 })
    ).toBe(0)
  })

  it('maps columns and rows', () => {
    expect(
      findGridIndexAtPosition({ ...hitTest, container: fakeContainer(), clientX: 262, clientY: 182 })
    ).toBe(6)
  })

  it('clamps past the last column and row', () => {
    expect(
      findGridIndexAtPosition({ ...hitTest, count: 20, container: fakeContainer(), clientX: 10_000, clientY: 10_000 })
    ).toBe(19)
  })

  it('accounts for scroll position', () => {
    const container = fakeContainer({ scrollTop: 16 + 3 * 156 })
    expect(
      findGridIndexAtPosition({ ...hitTest, container, clientX: 26, clientY: 0 })
    ).toBe(15)
  })

  it('returns null for an empty grid', () => {
    expect(
      findGridIndexAtPosition({ ...hitTest, count: 0, container: fakeContainer(), clientX: 10, clientY: 10 })
    ).toBeNull()
  })
})
