import { DirectoryContext, DirectoryContextDirectory, DirectoryId, DirectoryInfo } from './DirectoryBase'
import { getListingDirectoryKey } from './listingDirectory'

export const defaultSelection = Object.freeze({ indexes: new Set<number>(), last: undefined })
export function getBufferSelection(state: DirectoryContext, directory: DirectoryContextDirectory) {
  if (!directory) return defaultSelection
  const fullPath = getFullPathForBuffer(directory.directory)
  return state.vim.buffers[fullPath]?.selection
}

export function getCursorLine(state: DirectoryContext, directory: DirectoryContextDirectory) {
  if (!directory) return 0
  const fullPath = getFullPathForBuffer(directory.directory)
  return state.vim.buffers[fullPath]?.cursor?.line
}
export function getCursorLineForDirectoryId(state: DirectoryContext, directoryId: DirectoryId | undefined) {
  return getCursorLine(state, getActiveDirectory(state, directoryId))
}

export function selectBuffer(state: DirectoryContext, directoryId: DirectoryId | undefined) {
  const activeDirectory = getActiveDirectory(state, directoryId)
  const fullPath = getFullPathForBuffer(activeDirectory.directory)
  const buffer = state.vim.buffers[fullPath]
  return buffer
}

/**
 * The vim buffer that should currently render an insert-mode input for a directory.
 * Insert mode is global, so only the active directory may show an input. Otherwise every
 * visible pane whose cursor happens to be on the same line would render one too.
 */
export function getInsertBuffer(state: DirectoryContext, directoryId: DirectoryId) {
  if (state.vim.mode !== 'insert') return undefined
  if (state.activeDirectoryId !== directoryId) return undefined
  const directory = state.directoriesById[directoryId]
  if (!directory) return undefined
  const fullPath = getFullPathForBuffer(directory.directory)
  return state.vim.buffers[fullPath]
}

export function directoryInfoEquals(a: DirectoryInfo, b: DirectoryInfo): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'path' && b.type === 'path') return a.fullPath === b.fullPath
  if (a.type === 'tags' && b.type === 'tags') return a.color === b.color
  if (a.type === 'recents' && b.type === 'recents') return true
  return false
}
export function getActiveDirectory(context: DirectoryContext, directoryId: DirectoryId | undefined) {
  const dirId = directoryId ?? context.activeDirectoryId
  return context.directoriesById[dirId]
}
export function getFullPathForBuffer(directory: DirectoryInfo) {
  if (directory.type === 'path') return directory.fullPath
  return getListingDirectoryKey(directory)
}
