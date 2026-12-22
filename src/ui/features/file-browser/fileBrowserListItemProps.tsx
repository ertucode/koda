import { directoryStore } from './directoryStore/directory'
import { DerivedDirectoryItem, DirectoryId, RealDirectoryItem } from './directoryStore/DirectoryBase'

import { directoryHelpers } from './directoryStore/directoryHelpers'
import { perDirectoryDataHelpers } from './directoryStore/perDirectoryData'
import { getBufferSelection, selectBuffer } from './directoryStore/directoryPureHelpers'
import { fileDragDropHandlers, fileDragDropStore } from './fileDragDrop'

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
  const handleClick = perDirectoryDataHelpers.getOnClick(directoryId, item, index)
  return {
    onClick: e => {
      if (fileDragDropHandlers.consumeSuppressClick()) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      handleClick(e)
    },
    onMouseDown: e => {
      if (e.button !== 0) return
      // Shift+click is handled by the click event as an anchor-based range selection.
      if (e.shiftKey) return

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
        e.metaKey || e.ctrlKey,
        { x: e.clientX, y: e.clientY },
        scrollContainer,
      )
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
