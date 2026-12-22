import { DerivedDirectoryItem, DirectoryId, DirectoryInfo } from './directoryStore/DirectoryBase'
import { directorySelection } from './directoryStore/directorySelection'
import { fileDragDropHandlers } from './fileDragDrop'
import { findGridIndexAtPosition } from '@/lib/libs/table/gridGeometry'

// Find the closest row index based on mouse position
function findClosestRowIndex(e: React.MouseEvent, directoryId: DirectoryId): number | null {
  const container = e.currentTarget as HTMLElement
  // Check if container itself has data-list-id, otherwise query inside
  const listElement =
    container.getAttribute('data-list-id') === directoryId
      ? container
      : container.querySelector(`[data-list-id="${directoryId}"]`)
  if (!listElement) return null

  const element = listElement as HTMLElement
  const gridColumns = Number(element.dataset.gridColumns)
  if (gridColumns > 0) {
    return findGridIndexAtPosition({
      container: element,
      clientX: e.clientX,
      clientY: e.clientY,
      columns: gridColumns,
      count: Number(element.dataset.gridCount),
      itemHeight: Number(element.dataset.gridItemHeight),
      gap: Number(element.dataset.gridGap),
      padding: Number(element.dataset.gridPadding),
    })
  }

  const rowHeight = Number(element.dataset.virtualRowHeight)
  if (rowHeight > 0) {
    const count = Number(element.dataset.rowCount)
    if (!(count > 0)) return null
    const rect = element.getBoundingClientRect()
    const idx = Math.floor((e.clientY - rect.top) / rowHeight)
    return Math.max(0, Math.min(count - 1, idx))
  }

  const items = element.querySelectorAll('[data-list-item]')
  if (items.length === 0) return null

  const mouseY = e.clientY

  // Find the row closest to the click position
  let closestIdx = 0
  let closestDistance = Infinity

  items.forEach((item, idx) => {
    const rect = item.getBoundingClientRect()
    const itemCenterY = rect.top + rect.height / 2
    const distance = Math.abs(mouseY - itemCenterY)

    if (distance < closestDistance) {
      closestDistance = distance
      closestIdx = idx
    }
  })

  // If click is below all items, return the last index
  const lastItem = items[items.length - 1]
  if (lastItem) {
    const lastRect = lastItem.getBoundingClientRect()
    if (mouseY > lastRect.bottom) {
      return items.length - 1
    }
  }

  return closestIdx
}

export function fileBrowserListContainerProps({
  directory,
  directoryId,
  onContextMenu,
  data,
}: {
  directory: DirectoryInfo
  directoryId: DirectoryId
  onContextMenu: (e: React.MouseEvent, item: undefined) => void
  data: DerivedDirectoryItem[]
}): React.HTMLAttributes<HTMLElement> {
  return {
    onMouseDown: e => {
      if (e.button !== 0) return

      // Only handle clicks on empty space (not on rows)
      const target = e.target as HTMLElement
      const isOnRow = target.closest('[data-list-item]') !== null
      if (isOnRow) return

      // Don't start drag-to-select on header clicks
      const isOnHeader = target.closest('thead') !== null
      if (isOnHeader) return

      // Find the closest row to start selection from
      const startIdx = findClosestRowIndex(e, directoryId)
      if (startIdx === null) return

      // Prevent text selection while drag-to-select is active
      e.preventDefault()

      // Pass the scroll container for auto-scroll support
      const scrollContainer = e.currentTarget as HTMLElement

      fileDragDropHandlers.startDragToSelect(
        directoryId,
        e.metaKey || e.ctrlKey,
        { x: e.clientX, y: e.clientY },
        scrollContainer
      )
    },
    onClick: e => {
      if (fileDragDropHandlers.consumeSuppressClick()) return
      const target = e.target as HTMLElement
      if (target.closest('[data-list-item]') || target.closest('thead')) return
      directorySelection.resetSelection(directoryId)
    },
    onDragOver: e => fileDragDropHandlers.handleTableDragOver(e, directoryId),
    onDragLeave: fileDragDropHandlers.handleTableDragLeave,
    onDrop: e =>
      fileDragDropHandlers.handleTableDrop(
        e,
        directoryId,
        directory.type,
        directory.type === 'path' ? directory.fullPath : undefined
      ),
    onContextMenu: e => {
      if (data.length !== 0) return
      e.preventDefault()
      onContextMenu(e, undefined)
    },
  }
}
