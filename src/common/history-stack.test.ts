import { describe, expect, it } from 'vitest'
import { HistoryStack } from './history-stack.js'

describe('HistoryStack navigation', () => {
  it('starts at the initial item with nowhere to go', () => {
    const stack = new HistoryStack(['a'])

    expect(stack.current()).toBe('a')
    expect(stack.canGoPrev).toBe(false)
    expect(stack.hasNext).toBe(false)
  })

  it('goes straight to the previous item on the first goPrev', () => {
    const stack = new HistoryStack(['a'])
    stack.goNew('b')

    expect(stack.goPrev()).toBe('a')
    expect(stack.current()).toBe('a')
    expect(stack.canGoPrev).toBe(false)
  })

  it('goes forward again after going back', () => {
    const stack = new HistoryStack(['a'])
    stack.goNew('b')
    stack.goPrev()

    expect(stack.hasNext).toBe(true)
    expect(stack.goNext()).toBe('b')
    expect(stack.hasNext).toBe(false)
  })

  it('drops forward items when navigating to a new item after going back', () => {
    const stack = new HistoryStack(['a'])
    stack.goNew('b')
    stack.goPrev()
    stack.goNew('c')

    expect(stack.current()).toBe('c')
    expect(stack.hasNext).toBe(false)
    expect(stack.goPrev()).toBe('a')
  })

  it('walks back through every item', () => {
    const stack = new HistoryStack(['a'])
    stack.goNew('b')
    stack.goNew('c')

    expect(stack.goPrev()).toBe('b')
    expect(stack.goPrev()).toBe('a')
    expect(stack.canGoPrev).toBe(false)
  })
})
