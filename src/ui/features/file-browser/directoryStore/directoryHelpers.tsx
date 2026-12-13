import { getWindowElectron, homeDirectory, windowArgs } from '@/getWindowElectron'
import { toast } from '@/lib/components/toast'
import { ResultHandlerResult } from '@/lib/hooks/useDefaultResultHandler'
import { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { GenericError } from '@common/GenericError'
import { mergeMaybeSlashed } from '@common/merge-maybe-slashed'
import { PathHelpers } from '@common/PathHelpers'
import { dialogActions } from '../dialogStore'
import { directoryStore, loadDirectoryInfo } from './directory'
import { directoryLoadingHelpers } from './directoryLoadingStore'
import { recentsStore } from '../recents'
import { fileBrowserSettingsStore, fileBrowserSettingsHelpers } from '../settings'
import { TagColor, tagsStore, selectTagOpensInLastActiveTab } from '../tags'
import { FileBrowserCache } from '../FileBrowserCache'
import { directoryDerivedStores } from './directorySubscriptions'
import { DirectoryInfo, DirectoryId, DirectoryContextDirectory, DerivedDirectoryItem } from './DirectoryBase'
import {
  directoryInfoEquals,
  getActiveDirectory,
  getBufferSelection,
  getCursorLine,
  getCursorLineForDirectoryId,
  getLastActivePathDirectoryId,
} from './directoryPureHelpers'
import { initialDirectoryInfo } from '../defaultPath'
import { ArchiveHelpers } from '@common/ArchiveHelpers'
import { confirmation } from '@/lib/components/confirmation'
import { Tasks } from '@common/Tasks'
import { Brands } from '@common/Brands'
import { UnarchiveDialog } from '../components/UnarchiveDialog'
import { MultiFileTagsDialog } from '../components/MultiFileTagsDialog'
import { AssignTagsDialog } from '../components/AssignTagsDialog'
import { directorySizeCache } from '../directorySizeCache'
import { scrollRowIntoViewIfNeeded } from '@/lib/libs/table/globalTableScroll'

export const cd = async (newDirectory: DirectoryInfo, isNew: boolean, drectoryId: DirectoryId | undefined) => {
  const context = getActiveDirectory(directoryStore.getSnapshot().context, drectoryId)
  const directoryId = context.directoryId
  if (directoryInfoEquals(newDirectory, context.directory)) return
  if (isNew)
    directoryStore.send({
      type: 'historyGoNew',
      directory: newDirectory,
      directoryId,
    })
  directoryStore.send({
    type: 'setDirectory',
    directory: newDirectory,
    directoryId,
  })
  if (newDirectory.type === 'path') {
    recentsStore.send({
      type: 'addRecent',
      item: { fullPath: newDirectory.fullPath, type: 'dir' },
    })
  }
  return loadDirectoryInfo(newDirectory, directoryId)
}

const preloadDirectory = (dir: string) => {
  return FileBrowserCache.load(dir)
}

const getFullPath = (dir: string, directoryId: DirectoryId | undefined) => {
  if (dir.startsWith('/')) return dir
  const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
  if (context.directory.type === 'path') {
    return mergeMaybeSlashed(context.directory.fullPath, dir)
  }
  // Virtual listings already provide full paths.
  return dir
}

const getFullPathForItem = (item: GetFilesAndFoldersInDirectoryItem, directoryId: DirectoryId) => {
  return item.fullPath ?? getFullPath(item.name, directoryId)
}

const goNextOrPrev = async (directoryId: DirectoryId | undefined, nextOrPrev: 'Next' | 'Prev') => {
  const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
  const canGo = nextOrPrev === 'Next' ? context.historyStack.hasNext : context.historyStack.canGoPrev
  if (!canGo) return
  directoryStore.send({ type: `historyGo${nextOrPrev}`, directoryId })
  const newContext = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
  const directoryData = await loadDirectoryInfo(newContext.directory, directoryId)
  return createCdMetadata(directoryData, context)
}

const cdWithMetadata = async (newDirectory: DirectoryInfo, isNew: boolean, directoryId: DirectoryId) => {
  const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
  const directoryData = await cd(newDirectory, isNew, directoryId)
  return createCdMetadata(directoryData, context)
}

// TODO: Bunu selection restore icin yapıyoruz. Direkt olarak History içine koymak daha mantıklı sanki.
function createCdMetadata(
  directoryData: GetFilesAndFoldersInDirectoryItem[] | undefined,
  prevContext: DirectoryContextDirectory
) {
  return {
    directoryData,
    beforeNavigation: prevContext.directory,
  }
}

const changeDirectory = async (newDirectory: string, directoryId: DirectoryId) => {
  cd(
    {
      type: 'path',
      fullPath: getFullPath(newDirectory, directoryId),
    },
    true,
    directoryId
  )
}

const openFileFull = (fullPath: string) => getWindowElectron().openFile(fullPath)
const openFile = (filePath: string, directoryId: DirectoryId) => openFileFull(getFullPath(filePath, directoryId))

type ReturnOfGoPrev = Promise<
  | {
      directoryData: GetFilesAndFoldersInDirectoryItem[] | undefined
      beforeNavigation: DirectoryInfo
    }
  | undefined
>

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`
}

/**
 * Compares two directory data arrays to check if they're equal
 * Ignores size differences for directories as they may not be loaded yet
 */
export function areDirectoryContentsEqual(
  oldData: GetFilesAndFoldersInDirectoryItem[],
  newData: GetFilesAndFoldersInDirectoryItem[]
): boolean {
  if (oldData.length !== newData.length) return false

  // Create maps for faster lookup
  const oldMap = new Map(oldData.map(item => [item.fullPath ?? item.name, item]))

  for (const newItem of newData) {
    const key = newItem.fullPath ?? newItem.name
    const oldItem = oldMap.get(key)

    if (!oldItem) return false

    // Check if the essential properties are the same
    if (
      oldItem.type !== newItem.type ||
      oldItem.name !== newItem.name ||
      oldItem.modifiedTimestamp !== newItem.modifiedTimestamp
    ) {
      return false
    }

    // For files, also check the size
    if (newItem.type === 'file' && oldItem.size !== newItem.size) {
      return false
    }

    // For directories, we skip size comparison as it may not be loaded yet
  }

  return true
}

// Helper functions
export const directoryHelpers = {
  createNewItem: async (name: string, directoryId: DirectoryId): Promise<ResultHandlerResult> => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type !== 'path') {
      return GenericError.Message('Cannot create items in a read-only listing')
    }

    try {
      const result = await getWindowElectron().createFileOrFolder(context.directory.fullPath, name)
      if (result.success) {
        const itemName = name.endsWith('/') ? name.slice(0, -1) : name
        directoryStore.send({
          type: 'setPendingSelection',
          name: itemName,
          directoryId,
        })
        await loadDirectoryInfo(context.directory, directoryId)
      }
      return result
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred'
      return GenericError.Message(errorMessage)
    }
  },

  renameItem: async (
    item: GetFilesAndFoldersInDirectoryItem,
    newName: string,
    directoryId: DirectoryId
  ): Promise<ResultHandlerResult> => {
    try {
      if (!item) throw new Error('No item selected')
      const oldPath = item.fullPath ?? directoryHelpers.getFullPath(item.name, directoryId)
      const result = await getWindowElectron().renameFileOrFolder(oldPath, newName)
      if (result.success) {
        const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
        directoryStore.send({
          type: 'setPendingSelection',
          name: newName,
          directoryId,
        })
        await loadDirectoryInfo(context.directory, directoryId)
      }
      return result
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred'
      return GenericError.Message(errorMessage)
    }
  },

  setPendingSelection: (name: string | string[] | null, directoryId: DirectoryId | undefined) => {
    directoryStore.send({ type: 'setPendingSelection', name, directoryId })
  },

  changeDirectory,

  cd: (dir: DirectoryInfo, directoryId: DirectoryId | undefined) => cd(dir, true, directoryId),

  cdFull: (fullPath: string, directoryId: DirectoryId | undefined) => {
    return cd({ type: 'path', fullPath }, true, directoryId)
  },

  showTaggedFiles: (color: TagColor, directoryId: DirectoryId) => {
    return cd({ type: 'tags', color }, true, directoryId)
  },

  showRecents: (directoryId: DirectoryId) => {
    return cd({ type: 'recents' }, true, directoryId)
  },

  goNext: (directoryId: DirectoryId | undefined) => {
    return goNextOrPrev(directoryId, 'Next')
  },

  goPrev: (directoryId: DirectoryId | undefined) => {
    return goNextOrPrev(directoryId, 'Prev')
  },

  goUp: async (directoryId: DirectoryId | undefined) => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    const directory = context.directory
    // goUp only makes sense when in a path directory
    if (directory.type !== 'path') return

    const info: DirectoryInfo = {
      type: 'path',
      fullPath: PathHelpers.resolveUpDirectory(homeDirectory, directory.fullPath),
    }
    return await cdWithMetadata(info, true, context.directoryId)
  },

  toggleShowDotFiles: fileBrowserSettingsHelpers.toggleShowDotFiles,
  toggleFoldersOnTop: fileBrowserSettingsHelpers.toggleFoldersOnTop,
  setFileTypeFilter: fileBrowserSettingsHelpers.setFileTypeFilter,

  openFile,

  getFullPath,

  preloadDirectory,

  setSettings: fileBrowserSettingsHelpers.setSettings,

  reload: (directoryId: DirectoryId | undefined) => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    return loadDirectoryInfo(context.directory, context.directoryId)
  },

  reloadIfChanged: async (directoryId: DirectoryId) => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type !== 'path') return
    const currentData = context.directoryData

    try {
      const result = await FileBrowserCache.load(context.directory.fullPath)

      if (!result.success) {
        // Handle error - could show a toast or update error state
        console.error('Error reloading directory:', result.error)
        return
      }

      const newData = result.data
      const hasChanged = !areDirectoryContentsEqual(currentData, newData)

      if (hasChanged) {
        // Only update if the contents have actually changed
        directoryStore.send({
          type: 'setDirectoryData',
          data: newData,
          directoryId,
        })
      }
    } catch (e) {
      // If there's an error loading, don't update anything
      console.error('Error reloading directory:', e)
      return
    }
  },

  openItem: (item: GetFilesAndFoldersInDirectoryItem, directoryId: DirectoryId | undefined) => {
    const fullPath = item.fullPath || getFullPath(item.name, directoryId)
    if (item.type === 'dir') {
      if (windowArgs.isSelectAppMode) {
        if (item.name.endsWith('.app')) {
          getWindowElectron().sendSelectAppResult(fullPath)
          return
        }
      }

      const snapshot = directoryStore.getSnapshot()
      const context = getActiveDirectory(snapshot.context, directoryId)
      const directory = context.directory
      if (directory.type === 'tags' && selectTagOpensInLastActiveTab(directory.color)(tagsStore.get())) {
        const targetDirectoryId = getLastActivePathDirectoryId(snapshot.context, context.directoryId)
        if (targetDirectoryId) {
          void cd({ type: 'path', fullPath }, true, targetDirectoryId)
          directoryStore.trigger.setActiveDirectoryId({ directoryId: targetDirectoryId })
          return
        }
      }

      cd({ type: 'path', fullPath }, true, directoryId)
    } else {
      if (windowArgs.isSelectAppMode) {
        getWindowElectron().sendSelectAppResult(fullPath)
        return
      }
      const unarchiveMetadata = ArchiveHelpers.getUnarchiveMetadata(fullPath)
      if (unarchiveMetadata) {
        dialogActions.open({
          component: UnarchiveDialog,
          props: unarchiveMetadata,
        })
        return
      }

      recentsStore.send({
        type: 'addRecent',
        item: { fullPath, type: 'file' },
      })
      openFileFull(fullPath)
    }
  },

  openFileFull,

  openItemFull: (item: { type: 'dir' | 'file'; fullPath: string }, directoryId: DirectoryId) => {
    if (item.type === 'dir') {
      directoryHelpers.cdFull(item.fullPath, directoryId)
    } else {
      directoryHelpers.openFileFull(item.fullPath)
    }
  },

  handleDelete: async (
    items: GetFilesAndFoldersInDirectoryItem[],
    _tableData: DerivedDirectoryItem[],
    _directoryId: DirectoryId | undefined
  ) => {
    const activeDirectory = getActiveDirectory(directoryStore.getSnapshot().context, _directoryId)
    const directoryId = activeDirectory.directoryId

    const paths = items.map(item => item.fullPath ?? directoryHelpers.getFullPath(item.name, directoryId))

    const message = (
      <div>
        <p className="mb-2">
          Are you sure you want to delete {items.length === 1 ? 'this item' : `these ${items.length} items`}?
        </p>
        <ul className="list-disc pl-5 max-h-[200px] overflow-y-auto">
          {items.map((item, index) => (
            <li key={index} className="truncate">
              {item.name}
            </li>
          ))}
        </ul>
      </div>
    )

    confirmation.trigger.confirm({
      title: 'Confirm Delete',
      message,
      confirmText: 'Delete',
      onConfirm: () => {
        void (async () => {
          const clientMetadata = directoryHelpers.getClientMetadata(activeDirectory)
          const deletedPaths = new Set(paths.map(path => PathHelpers.expandHome(homeDirectory, path)))
          const affectedDirectories: {
            directoryId: DirectoryId
            directory: DirectoryInfo
            previousData: GetFilesAndFoldersInDirectoryItem[]
            optimisticData: GetFilesAndFoldersInDirectoryItem[]
          }[] = []

          for (const directory of Object.values(directoryStore.getSnapshot().context.directoriesById)) {
            const optimisticData = directory.directoryData.filter(item => {
              const fullPath =
                item.fullPath ??
                (directory.directory.type === 'path'
                  ? mergeMaybeSlashed(directory.directory.fullPath, item.name)
                  : undefined)

              return !fullPath || !deletedPaths.has(PathHelpers.expandHome(homeDirectory, fullPath))
            })

            if (optimisticData.length === directory.directoryData.length) continue

            affectedDirectories.push({
              directoryId: directory.directoryId,
              directory: directory.directory,
              previousData: directory.directoryData,
              optimisticData,
            })
            directoryStore.send({
              type: 'setDirectoryData',
              data: optimisticData,
              directoryId: directory.directoryId,
            })
          }

          const rollback = () => {
            for (const affected of affectedDirectories) {
              const current = directoryStore.getSnapshot().context.directoriesById[affected.directoryId]
              if (!current || !directoryInfoEquals(current.directory, affected.directory)) continue

              if (current.directoryData === affected.optimisticData) {
                directoryStore.send({
                  type: 'setDirectoryData',
                  data: affected.previousData,
                  directoryId: affected.directoryId,
                })
              }
              void loadDirectoryInfo(current.directory, affected.directoryId)
            }
          }

          try {
            // Delete all selected files/folders
            const result = await getWindowElectron().deleteFiles(
              paths,
              clientMetadata,
              fileBrowserSettingsStore.getSnapshot().context.settings.trashForDelete
            )

            if (!result.success) {
              rollback()
              toast.show(result)
              return
            }
          } catch (error) {
            rollback()
            console.error('Error deleting files:', error)
            toast.show({
              severity: 'error',
              message: error instanceof Error ? error.message : 'Error deleting files',
            })
          }
        })()
      },
    })
  },

  onGoUpOrPrev: async (
    fn: (directoryId: DirectoryId | undefined) => ReturnOfGoPrev,
    directoryId: DirectoryId | undefined
  ) => {
    const metadata = await fn(directoryId)
    if (!metadata) return
    const { directoryData, beforeNavigation } = metadata
    const id = getActiveDirectory(directoryStore.getSnapshot().context, directoryId).directoryId

    setTimeout(() => {
      if (!directoryData) return
      if (beforeNavigation.type !== 'path') return
      const beforeNavigationName = PathHelpers.name(beforeNavigation.fullPath)
      const visibleDirectoryData = directoryDerivedStores.get(id)?.getFilteredDirectoryData()
      if (!visibleDirectoryData) return
      const idx = visibleDirectoryData.findIndex(i => i.str === beforeNavigationName)
      if (idx === -1) return
      directoryStore.trigger.setCursor({ cursor: { line: idx }, directoryId: id })
      scrollRowIntoViewIfNeeded(id, idx)
    }, 5)
  },

  openItemOnCursor: (data: DerivedDirectoryItem[], directoryId: DirectoryId | undefined) => {
    const snapshot = directoryStore.getSnapshot()
    const cursorLine = getCursorLineForDirectoryId(snapshot.context, directoryId) || 0
    const itemToOpen = data[cursorLine]
    if (itemToOpen.type !== 'real') return

    directoryHelpers.openItem(itemToOpen.item, directoryId)
  },

  openAssignTagsDialog: (fullPath: string, data: GetFilesAndFoldersInDirectoryItem[], directoryId: DirectoryId) => {
    const snapshot = directoryStore.getSnapshot()
    const selection = getBufferSelection(snapshot.context, getActiveDirectory(snapshot.context, directoryId))
    const indexes = selection.indexes
    const selectedIndexes = [...indexes.values()]
    const selectedItems = selectedIndexes.map(i => {
      const item = data[i]
      return item.fullPath ?? directoryHelpers.getFullPath(item.name, directoryId)
    })
    if (selectedItems.length > 1) {
      // Multiple files selected - use grid dialog
      dialogActions.open({
        component: MultiFileTagsDialog,
        props: {
          fullPaths: selectedItems,
        },
      })
    } else {
      // Single file - use standard dialog
      dialogActions.open({
        component: AssignTagsDialog,
        props: { fullPath },
      })
    }
  },

  getFullPathForItem,
  getSelectedItemsOrCurrentItem(index: number, directoryId: DirectoryId) {
    const snapshot = directoryStore.getSnapshot()
    const selection = getBufferSelection(snapshot.context, getActiveDirectory(snapshot.context, directoryId))
    const tableData = directoryDerivedStores.get(directoryId)?.getFilteredDirectoryData()!
    const item = tableData[index]

    const alreadySelected = selection.indexes.has(index)
    return alreadySelected ? [...selection.indexes].map(i => tableData[i]) : [item]
  },

  isDirectoryId: (id: $Maybe<string>) => {
    return id && id.startsWith('dir-')
  },

  openFolderInNewTab: (item: GetFilesAndFoldersInDirectoryItem, directoryId: DirectoryId) => {
    if (item.type !== 'dir') return

    const fullPath = getFullPath(item.name, directoryId)
    directoryHelpers.createDirectory({
      fullPath: fullPath,
    })
  },
  openContainingFolderInNewTab: (item: GetFilesAndFoldersInDirectoryItem, directoryId: DirectoryId) => {
    const fullPath = getFullPath(item.name, directoryId)
    directoryHelpers.createDirectory({
      fullPath: PathHelpers.resolveUpDirectory(homeDirectory, PathHelpers.parent(fullPath).path),
    })
  },

  createArchive: async (
    filePaths: string[],
    archiveName: string,
    archiveType: string,
    directoryId: DirectoryId
  ): Promise<ResultHandlerResult> => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type !== 'path') {
      return GenericError.Message('Cannot create archive in a read-only listing')
    }

    try {
      // Ensure archive name has the correct extension
      const finalArchiveName = archiveName.endsWith(archiveType) ? archiveName : `${archiveName}${archiveType}`
      const destinationArchivePath = mergeMaybeSlashed(context.directory.fullPath, finalArchiveName)

      await getWindowElectron().startArchive(
        archiveType as any,
        filePaths,
        destinationArchivePath,
        directoryHelpers.getClientMetadata(context)
      )

      // The task system will handle the progress and reload
      return { success: true, data: { path: destinationArchivePath } }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred'
      return GenericError.Message(errorMessage)
    }
  },

  extractArchive: async (
    archiveFilePath: string,
    targetName: string,
    archiveType: string,
    directoryId: DirectoryId,
    extractionMode: 'folder' | 'single-item' = 'folder'
  ): Promise<ResultHandlerResult> => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type !== 'path') {
      return GenericError.Message('Cannot extract archive in a read-only listing')
    }

    try {
      const destinationPath = mergeMaybeSlashed(context.directory.fullPath, targetName)

      await getWindowElectron().startUnarchive(
        archiveType as any,
        archiveFilePath,
        destinationPath,
        directoryHelpers.getClientMetadata(context),
        extractionMode === 'single-item'
      )

      // The task system will handle the progress and reload
      return { success: true, data: { path: destinationPath } }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred'
      return GenericError.Message(errorMessage)
    }
  },

  loadDirectorySizes: async (directoryId: DirectoryId | undefined, specificDirName?: string): Promise<void> => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type !== 'path') {
      toast.show({
        message: 'Cannot load directory sizes in a read-only listing',
        severity: 'error',
      })
      return
    }

    directoryLoadingHelpers.startLoading(context.directoryId)
    try {
      // Build knownSizes from cache to avoid recalculating unchanged directories
      const knownSizes: { name: string; modifiedTimestamp: number; size: number }[] = []
      for (const item of context.directoryData) {
        if (item.type === 'dir' && item.fullPath && item.modifiedTimestamp != null) {
          const cached = directorySizeCache.getRaw(item.fullPath)
          if (cached) {
            knownSizes.push({
              name: item.name,
              modifiedTimestamp: cached.modifiedTimestamp,
              size: cached.size,
            })
          }
        }
      }

      const sizes = await getWindowElectron().getDirectorySizes(
        context.directory.fullPath,
        specificDirName,
        knownSizes.length > 0 ? knownSizes : undefined
      )

      // Update the directory data with the new sizes and cache them
      const updatedData = context.directoryData.map(item => {
        if (item.type === 'dir' && sizes[item.name] !== undefined) {
          const size = sizes[item.name]
          const sizeStr = formatBytes(size)

          // Cache the size for this directory
          if (item.fullPath && item.modifiedTimestamp != null) {
            directorySizeCache.set(item.fullPath, item.modifiedTimestamp, size, sizeStr)
          }

          return {
            ...item,
            size,
            sizeStr,
          }
        }
        return item
      })

      directoryStore.send({
        type: 'setDirectoryData',
        data: updatedData,
        directoryId: context.directoryId,
      })

      if (specificDirName) {
        toast.show({
          message: `Loaded size for ${specificDirName}`,
          severity: 'success',
        })
      } else {
        toast.show({
          message: `Loaded sizes for all directories`,
          severity: 'success',
        })
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load directory sizes'
      toast.show({
        message: errorMessage,
        severity: 'error',
      })
    } finally {
      directoryLoadingHelpers.endLoading(context.directoryId)
    }
  },
  createDirectory: (opts: { tabId?: string; fullPath?: string }) => {
    const directory: Extract<DirectoryInfo, { type: 'path' }> = opts.fullPath
      ? { type: 'path', fullPath: opts.fullPath }
      : initialDirectoryInfo

    FileBrowserCache.load(directory.fullPath).then(result => {
      if (result.success) {
        directoryStore.trigger.createLoadedDirectory({
          fullPath: directory.fullPath,
          directoryData: result.data,
          tabId: opts.tabId,
        })
      } else {
        // If load fails, create with empty data - the error will be shown by loadDirectoryPath
        directoryStore.send({ type: 'createDirectory', ...opts })
      }
    })
  },

  getOpenedPath: (directoryId: DirectoryId | undefined) => {
    const context = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    if (context.directory.type === 'path') return context.directory.fullPath

    return undefined
  },
  checkAndReloadDirectories(
    path: Brands.ExpandedPath,
    fileToSelect: $Maybe<string> | ((dir: DirectoryContextDirectory) => $Maybe<string | number>)
  ) {
    const directories = directoryStore.getSnapshot().context.directoriesById

    for (const dir of Object.values(directories)) {
      if (dir.directory.type !== 'path') continue

      if (PathHelpers.expandHome(homeDirectory, dir.directory.fullPath) === path) {
        directoryHelpers.reload(dir.directoryId).then(() => {
          if (fileToSelect) {
            const fs = typeof fileToSelect === 'string' ? fileToSelect : fileToSelect(dir)
            if (typeof fs === 'number') {
              directoryStore.trigger.setCursor({ directoryId: dir.directoryId, cursor: { line: fs } })
            } else if (fs) directoryHelpers.setPendingSelection(fs, dir.directoryId)
          }
        })

        return
      }
    }
  },
  getClientMetadata: (d: DirectoryContextDirectory): Tasks.ClientMetadata => {
    const snapshot = directoryStore.getSnapshot()
    const selection = getBufferSelection(snapshot.context, getActiveDirectory(snapshot.context, d.directoryId))
    const cursorLine = getCursorLine(snapshot.context, getActiveDirectory(snapshot.context, d.directoryId))
    return {
      directoryId: d.directoryId,
      cursorLine,
      selection,
    }
  },
}
