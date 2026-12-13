import { describe, expect, it, vi } from 'vitest'

vi.mock('@/getWindowElectron', () => ({
  getWindowElectron: () => ({ getWindowArgs: () => '' }),
  homeDirectory: '/Users/test',
  windowArgs: {},
}))

import { DirectoryInfo, DirectoryViewModeOverride } from './DirectoryBase'
import { getEffectiveViewMode, resolveViewMode, getViewOverrideForMode, toggleViewOverride } from './viewMode'
import { pathViewModeRuleKey, ViewModeRules } from '../viewModeRules'

const pictures: DirectoryInfo = { type: 'path', fullPath: '/Users/test/Pictures' }
const pictures2024: DirectoryInfo = { type: 'path', fullPath: '/Users/test/Pictures/2024' }

describe('resolveViewMode', () => {
  it('falls back to list for folders without rules', () => {
    expect(resolveViewMode(pictures, {}).mode).toBe('list')
  })

  it('uses the kind default for listing directories', () => {
    expect(resolveViewMode({ type: 'recents' }, {}).mode).toBe('grid')
    expect(resolveViewMode({ type: 'tags', color: 'red' }, {}).mode).toBe('list')
  })

  it('uses an exact folder rule', () => {
    const rules: ViewModeRules = { [pathViewModeRuleKey('/Users/test/Pictures')]: 'grid' }
    const resolved = resolveViewMode(pictures, rules)
    expect(resolved.mode).toBe('grid')
    expect(resolved.rule?.inherited).toBe(false)
  })

  it('inherits rules from ancestor folders', () => {
    const rules: ViewModeRules = { [pathViewModeRuleKey('/Users/test/Pictures')]: 'grid' }
    const resolved = resolveViewMode(pictures2024, rules)
    expect(resolved.mode).toBe('grid')
    expect(resolved.rule?.inherited).toBe(true)
  })

  it('prefers the nearest ancestor rule', () => {
    const rules: ViewModeRules = {
      [pathViewModeRuleKey('/Users/test/Pictures')]: 'grid',
      [pathViewModeRuleKey('/Users/test/Pictures/2024')]: 'list',
    }
    expect(resolveViewMode(pictures2024, rules).mode).toBe('list')
  })

  it('treats trailing slashes and ~ as the same folder', () => {
    const rules: ViewModeRules = { [pathViewModeRuleKey('~/Pictures')]: 'grid' }
    const directory: DirectoryInfo = { type: 'path', fullPath: '/Users/test/Pictures/' }
    expect(resolveViewMode(directory, rules).mode).toBe('grid')
  })

  it('treats the home folder as one folder, whether written ~/ or absolute', () => {
    const rules: ViewModeRules = { [pathViewModeRuleKey('~/')]: 'grid' }
    expect(resolveViewMode({ type: 'path', fullPath: '/Users/test' }, rules).mode).toBe('grid')
    expect(resolveViewMode({ type: 'path', fullPath: '~/' }, rules).mode).toBe('grid')
    expect(pathViewModeRuleKey('/Users/test/')).toBe(pathViewModeRuleKey('~/'))
  })

  it('saves listing rules per tag and for recents', () => {
    const rules: ViewModeRules = {
      'listing:recents': 'list',
      'listing:tag:red': 'grid',
    }
    expect(resolveViewMode({ type: 'recents' }, rules).mode).toBe('list')
    expect(resolveViewMode({ type: 'tags', color: 'red' }, rules).mode).toBe('grid')
    expect(resolveViewMode({ type: 'tags', color: 'blue' }, rules).mode).toBe('list')
  })
})

describe('temporary view override', () => {
  it('switches away from the current mode and remembers the previous one', () => {
    expect(toggleViewOverride(undefined, 'list')).toEqual({ mode: 'grid', prev: 'list' })
  })

  it('cancels when switching back to the previous mode', () => {
    const override: DirectoryViewModeOverride = { mode: 'grid', prev: 'list' }
    expect(toggleViewOverride(override, 'grid')).toBeUndefined()
  })

  it('wins over saved rules', () => {
    const rules: ViewModeRules = { [pathViewModeRuleKey('/Users/test/Pictures')]: 'grid' }
    expect(getEffectiveViewMode(pictures, { mode: 'list', prev: 'list' }, rules)).toBe('list')
    expect(getEffectiveViewMode(pictures, undefined, rules)).toBe('grid')
  })

  it('ignores pressing the mode that is already shown', () => {
    const override: DirectoryViewModeOverride = { mode: 'grid', prev: 'list' }
    expect(getViewOverrideForMode(override, 'grid', 'grid')).toBe(override)
    expect(getViewOverrideForMode(undefined, 'list', 'list')).toBeUndefined()
  })

  it('keeps the original previous mode while overriding further', () => {
    const override: DirectoryViewModeOverride = { mode: 'grid', prev: 'list' }
    expect(getViewOverrideForMode(override, 'list', 'grid')).toBeUndefined()
    expect(getViewOverrideForMode(undefined, 'grid', 'list')).toEqual({ mode: 'grid', prev: 'list' })
  })
})
