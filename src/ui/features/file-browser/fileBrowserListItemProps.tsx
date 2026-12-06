import { directoryStore } from './directoryStore/directory'
import { DerivedDirectoryItem, DirectoryId, RealDirectoryItem } from './directoryStore/DirectoryBase'

import { directoryHelpers } from './directoryStore/directoryHelpers'
import { perDirectoryDataHelpers } from './directoryStore/perDirectoryData'
import { getBufferSelection, selectBuffer } from './directoryStore/directoryPureHelpers'
import { fileDragDropHandlers, fileDragDropStore } from './fileDragDrop'
import { findRowIndexAtPosition } from './fileDragDrop'

export function fileBrowserListItemProps({
  item: i,
  index,
  directoryId,
  onContextMenu,
}: {
  item: DerivedDirectoryItem
  index: number
  directoryId: DirectoryId
  onContextMenu: (e: React.MouseEvent, item: { item: DerivedDirectoryItem; index: number }) => void
}): React.HTMLAttributes<HTMLElement> | undefined {
  if (i.type === 'str') return undefined
  const item = i.item
  return {
    onClick: perDirectoryDataHelpers.getOnClick(directoryId, item, index),
    onMouseDown: e => {
      if (e.button !== 0) return

      // Check if click is on a no-drag-to-select element (like the file name)
      const target = e.target as HTMLElement
      const buffer = selectBuffer(directoryStore.getSnapshot().context, directoryId)
      if (!buffer) return
      if (buffer.selection.indexes.has(index)) return

      const isOnNoDragToSelect = target.closest('[data-no-drag-to-select]') !== null
      if (isOnNoDragToSelect) return

      // Find the scroll container for auto-scroll support (the div with overflow-auto)
      const scrollContainer = target.closest('[data-scroll-container]') as HTMLElement | null

      fileDragDropHandlers.startDragToSelect(
        directoryId,
        e.metaKey,
        { x: e.clientX, y: e.clientY },
        scrollContainer,
      )
    },
    onMouseEnter: () => {
      const dragState = fileDragDropStore.getSnapshot()

      // If we're in drag-to-select mode for this directory, update the selection
      if (dragState.context.isDragToSelect && dragState.context.dragToSelectDirectoryId === directoryId && dragState.context.dragToSelectStartPosition) {
        const scrollContainer = document.querySelector('[data-scroll-container]') as HTMLElement | null
        if (!scrollContainer) return
        const startIdx = findRowIndexAtPosition(
          scrollContainer,
          dragState.context.dragToSelectStartPosition,
          directoryId
        )
        if (startIdx === null) return
        const currentIdx = index

        const state = directoryStore.getSnapshot()
        const directory = state.context.directoriesById[directoryId]
        const viewMode = directory?.viewMode ?? 'list'
        const withMetaKey = dragState.context.dragToSelectWithMetaKey

        // Create selection range from start to current
        const minIdx = Math.min(startIdx, currentIdx)
        const maxIdx = Math.max(startIdx, currentIdx)
        const newIndexes = new Set<number>()

        // If metaKey is pressed, use linear selection regardless of view mode
        if (viewMode === 'grid' && !withMetaKey) {
          // In grid mode, select items in a rectangular area. The grid's
          // columns come from the virtualizer so this also works when only the
          // visible rows are mounted.
          const container = document.querySelector(`[data-list-id="${directoryId}"]`) as HTMLElement | null
          const cols = Math.max(1, Number(container?.dataset.gridColumns ?? 1))

          // Calculate row and column for start and current
          const startRow = Math.floor(startIdx / cols)
          const startCol = startIdx % cols
          const currentRow = Math.floor(currentIdx / cols)
          const currentCol = currentIdx % cols

          const minRow = Math.min(startRow, currentRow)
          const maxRow = Math.max(startRow, currentRow)
          const minCol = Math.min(startCol, currentCol)
          const maxCol = Math.max(startCol, currentCol)

          // Select all items in the rectangular area
          const totalItems = directory.directoryData.length
          for (let row = minRow; row <= maxRow; row++) {
            for (let col = minCol; col <= maxCol; col++) {
              const idx = row * cols + col
              if (idx < totalItems) {
                newIndexes.add(idx)
              }
            }
          }
        } else {
          // In list mode, select all items between start and current
          for (let i = minIdx; i <= maxIdx; i++) {
            newIndexes.add(i)
          }
        }

        directoryStore.send({
          type: 'setSelection',
          indexes: newIndexes,
          last: currentIdx,
          directoryId,
        })
      }
    },
    onMouseUp: () => {
      const dragState = fileDragDropStore.getSnapshot()
      if (dragState.context.isDragToSelect) {
        fileDragDropHandlers.endDragToSelect()
      }
    },
    onContextMenu: e => {
      e.preventDefault()
      directoryStore.trigger.selectManually({ index, directoryId })
      onContextMenu(e, { item: i, index })
    },
    onPointerDown: e => {
      if (item.type === 'dir') {
        directoryHelpers.preloadDirectory(item.fullPath ?? directoryHelpers.getFullPath(item.name, directoryId))
      }

      const target = e.currentTarget as HTMLElement
      const eventTarget = e.target as HTMLElement
      const isOnNoDragToSelect = eventTarget.closest('[data-no-drag-to-select]') !== null

      // Enable file dragging when clicking on no-drag-to-select zones (like file name)
      // or when clicking anywhere on a selected item
      const state = directoryStore.getSnapshot()
      const directory = state.context.directoriesById[directoryId]
      const selection = getBufferSelection(state.context, directory)
      const isSelected = selection?.indexes.has(index) ?? false

      target.draggable = isOnNoDragToSelect || isSelected
    },
    onDragStart: async e => {
      // Always use native drag (enables dragging to external apps)
      e.preventDefault()

      const items = directoryHelpers.getSelectedItemsOrCurrentItem(index, directoryId) as RealDirectoryItem[]

      const dragItems = items.map(i => ({
        fullPath: directoryHelpers.getFullPathForItem(i.item, directoryId),
        type: i.item.type,
        name: i.item.name,
      }))

      // Start native drag (handles both in-app state and Electron native drag)
      await fileDragDropHandlers.startNativeDrag(dragItems, directoryId, e)

      // Also copy files to clipboard for paste operations
      await fileDragDropHandlers.handleRowDragStart(items)
    },
    onDragEnd: () => {
      // Clear active drag when drag ends
      fileDragDropHandlers.clearActiveDrag()
    },
    onDragOver: e => {
      fileDragDropHandlers.handleRowDragOver(e, index, item.type === 'dir', directoryId)
    },
    onDragLeave: e => {
      fileDragDropHandlers.handleRowDragLeave(e)
    },
    onDrop: async e => {
      await fileDragDropHandlers.handleRowDrop(e, item, directoryId)
    },
    draggable: false,
  }
}
