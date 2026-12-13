import { describe, expect, it, vi } from 'vitest'

vi.mock('@/getWindowElectron', () => ({
  getWindowElectron: () => ({ getWindowArgs: () => '' }),
  homeDirectory: '/Users/test',
  windowArgs: {},
}))

import { HistoryStack } from '@common/history-stack'
import { VimEngine } from '@common/VimEngine'
import { DirectoryContext, DirectoryContextDirectory, DirectoryId } from './DirectoryBase'
import { getInsertBuffer, getLastActivePathDirectoryId } from './directoryPureHelpers'

function createDirectory(directoryId: DirectoryId, fullPath: string): DirectoryContextDirectory {
  return {
    directoryId,
    directory: { type: 'path', fullPath },
    loading: false,
    directoryData: [],
    directoryDataFor: fullPath,
    error: undefined,
    historyStack: new HistoryStack([]),
    pendingSelection: null,
    viewMode: 'list',
    viewOverride: undefined,
    localSort: undefined,
  }
}

function createState(overrides: Partial<DirectoryContext> = {}): DirectoryContext {
  const downloadsId = 'downloads' as DirectoryId
  const homeId = 'home' as DirectoryId
  const downloadsBuffer = VimEngine.defaultBuffer('~/Downloads', [])
  const homeBuffer = VimEngine.defaultBuffer('~', [])

  return {
    directoriesById: {
      [downloadsId]: createDirectory(downloadsId, '~/Downloads'),
      [homeId]: createDirectory(homeId, '~'),
    },
    directoryOrder: [downloadsId, homeId],
    activeDirectoryId: downloadsId,
    activeDirectoryHistory: [downloadsId],
    vim: {
      ...VimEngine.defaultState(),
      mode: 'insert',
      buffers: {
        '~/Downloads': downloadsBuffer,
        '~': homeBuffer,
      },
    },
    ...overrides,
  }
}

describe('getInsertBuffer', () => {
  const downloadsId = 'downloads' as DirectoryId
  const homeId = 'home' as DirectoryId

  it('returns the buffer for the active directory while in insert mode', () => {
    const state = createState()
    expect(getInsertBuffer(state, downloadsId)).toBe(state.vim.buffers['~/Downloads'])
  })

  it('does not return a buffer for inactive directories', () => {
    const state = createState()
    expect(getInsertBuffer(state, homeId)).toBeUndefined()
  })

  it('does not return a buffer outside insert mode', () => {
    const state = createState({ vim: { ...VimEngine.defaultState(), mode: 'normal' } })
    expect(getInsertBuffer(state, downloadsId)).toBeUndefined()
  })
})

describe('getLastActivePathDirectoryId', () => {
  const downloadsId = 'downloads' as DirectoryId
  const homeId = 'home' as DirectoryId
  const tagsId = 'tags' as DirectoryId

  function withTagsDirectory(state: DirectoryContext): DirectoryContext {
    return {
      ...state,
      directoryOrder: [...state.directoryOrder, tagsId],
      directoriesById: {
        ...state.directoriesById,
        [tagsId]: {
          ...createDirectory(tagsId, 'tag:red'),
          directory: { type: 'tags', color: 'red' },
        },
      },
    }
  }

  it('returns the previously active path directory', () => {
    const state = createState({ activeDirectoryHistory: [downloadsId, homeId] })
    expect(getLastActivePathDirectoryId(state, homeId)).toBe(downloadsId)
  })

  it('skips tags listings', () => {
    const state = withTagsDirectory(
      createState({ activeDirectoryHistory: [downloadsId, tagsId, homeId] })
    )
    expect(getLastActivePathDirectoryId(state, homeId)).toBe(downloadsId)
  })

  it('returns undefined when there is no other path directory', () => {
    const state = createState({ activeDirectoryHistory: [homeId] })
    expect(getLastActivePathDirectoryId(state, homeId)).toBeUndefined()
  })
})
