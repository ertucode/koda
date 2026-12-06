/**
 * Global utility for scrolling table rows into view without needing refs.
 * Uses data-list-id attribute to identify tables in the DOM.
 */

import { fileDragDropHandlers } from '@/features/file-browser/fileDragDrop'
import { TableItemFinder } from './TableItemFinder'
import { DirectoryId } from '@/features/file-browser/directoryStore/DirectoryBase'

export function scrollRowIntoViewIfNeeded(
  tableId: DirectoryId,
  rowIndex: number,
  block: ScrollLogicalPosition = 'nearest'
) {
  if (fileDragDropHandlers.isDragToSelect()) return

  const container = TableItemFinder.findContainer(tableId)
  if (!container) return

  const scrollContainer = container.closest('[data-scroll-container]') as HTMLElement | null
  if (!scrollContainer) {
    console.warn(`Scroll container not found for table "${tableId}"`)
    return
  }

  const rowHeight = Number(container.dataset.virtualRowHeight)
  if (rowHeight > 0) {
    const count = Number(container.dataset.rowCount)
    if (!Number.isFinite(count) || count <= 0) return

    const headerHeight = Number(container.dataset.headerHeight ?? 0)
    const index = Math.max(0, Math.min(count - 1, rowIndex))
    const rowTop = headerHeight + index * rowHeight
    const rowBottom = rowTop + rowHeight
    const viewTop = scrollContainer.scrollTop
    const viewBottom = viewTop + scrollContainer.clientHeight

    let nextScrollTop = viewTop
    if (rowTop < viewTop) {
      nextScrollTop = rowTop
    } else if (rowBottom > viewBottom) {
      nextScrollTop = rowBottom - scrollContainer.clientHeight
    }

    if (nextScrollTop !== viewTop) {
      scrollContainer.scrollTop = Math.max(0, nextScrollTop)
    }
    return
  }

  const gridColumns = Number(container.dataset.gridColumns)
  if (gridColumns > 0) {
    const count = Number(container.dataset.gridCount)
    if (!Number.isFinite(count) || count <= 0) return

    const itemHeight = Number(container.dataset.gridItemHeight)
    const gap = Number(container.dataset.gridGap)
    const padding = Number(container.dataset.gridPadding)
    const index = Math.max(0, Math.min(count - 1, rowIndex))
    const row = Math.floor(index / gridColumns)
    const rowTop = padding + row * (itemHeight + gap)
    const rowBottom = rowTop + itemHeight
    const viewTop = scrollContainer.scrollTop
    const viewBottom = viewTop + scrollContainer.clientHeight

    let nextScrollTop = viewTop
    if (rowTop < viewTop) {
      nextScrollTop = rowTop
    } else if (rowBottom > viewBottom) {
      nextScrollTop = rowBottom - scrollContainer.clientHeight
    }

    if (nextScrollTop !== viewTop) {
      scrollContainer.scrollTop = Math.max(0, nextScrollTop)
    }
    return
  }

  const found = TableItemFinder.findItem(tableId, rowIndex)
  if (!found) return
  const { row } = found

  const containerRect = scrollContainer.getBoundingClientRect()
  const rowRect = row.getBoundingClientRect()
  const isInView = rowRect.top >= containerRect.top && rowRect.bottom <= containerRect.bottom

  if (!isInView) {
    row.scrollIntoView({ block })
  }
}
