import { describe, expect, it } from 'vitest'
import { computeVirtualRange } from './useVirtualRows'

const base = {
  rowHeight: 25.5,
  headerHeight: 30,
  overscan: 12,
  clientHeight: 800,
}

describe('computeVirtualRange', () => {
  it('starts at the top of the list', () => {
    expect(computeVirtualRange({ ...base, count: 10_000, scrollTop: 0 })).toEqual({
      start: 0,
      end: 45,
    })
  })

  it('accounts for the header offset', () => {
    expect(computeVirtualRange({ ...base, count: 10_000, scrollTop: 30 })).toEqual({
      start: 0,
      end: 45,
    })

    expect(computeVirtualRange({ ...base, count: 10_000, scrollTop: 30 + 25.5 })).toEqual({
      start: 0,
      end: 46,
    })
  })

  it('moves the window with the scroll position', () => {
    const scrollTop = 30 + 100 * 25.5
    expect(computeVirtualRange({ ...base, count: 10_000, scrollTop })).toEqual({
      start: 88,
      end: 145,
    })
  })

  it('clamps to the end of the list', () => {
    const scrollTop = 30 + 990 * 25.5
    expect(computeVirtualRange({ ...base, count: 1_000, scrollTop })).toEqual({
      start: 978,
      end: 1_000,
    })
  })

  it('handles an empty list', () => {
    expect(computeVirtualRange({ ...base, count: 0, scrollTop: 0 })).toEqual({
      start: 0,
      end: 0,
    })
  })
})
