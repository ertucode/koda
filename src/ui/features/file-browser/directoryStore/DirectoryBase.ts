import { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { HistoryStack } from '@common/history-stack'
import { TagColor } from '../tags'
import { SortState } from '../schemas'
import { GenericError } from '@common/GenericError'
import { VimEngine } from '@common/VimEngine'
import { Brands } from '@common/Brands'

export type DirectoryInfo =
  | { type: 'path'; fullPath: string }
  | { type: 'tags'; color: TagColor }
  | { type: 'recents' }
export type DirectoryType = DirectoryInfo['type']
export type ListingDirectoryInfo = Exclude<DirectoryInfo, { type: 'path' }>
export type DirectoryViewMode = 'list' | 'grid'

export type DirectoryId = Brands.DirectoryId
export type DerivedDirectoryItem = VimEngine.BufferItem
export type RealDirectoryItem = Extract<DerivedDirectoryItem, { type: 'real' }>
export type StrDirectoryItem = Extract<DerivedDirectoryItem, { type: 'str' }>

export type DirectoryLocalSort = {
  actual: SortState
  basedOn: SortState | undefined
}

export type DirectoryContextDirectory = {
  directoryId: DirectoryId
  directory: DirectoryInfo
  loading: boolean
  directoryData: GetFilesAndFoldersInDirectoryItem[]
  // Identifies which directory owns directoryData while navigation is loading.
  directoryDataFor: string
  error: GenericError | undefined
  historyStack: HistoryStack<DirectoryInfo>
  pendingSelection: string | string[] | null
  viewMode: DirectoryViewMode
  localSort: DirectoryLocalSort | undefined
}

export type DirectoryContext = {
  directoriesById: { [id: DirectoryId]: DirectoryContextDirectory }
  directoryOrder: DirectoryId[]
  activeDirectoryId: DirectoryId
  // Most recently activated directories, oldest first. Used to find the tab that was
  // active before the current one (e.g. when opening tag results in another tab).
  activeDirectoryHistory: DirectoryId[]
  vim: VimEngine.State
}
