import { DirectoryId } from '@/features/file-browser/directoryStore/DirectoryBase'

export namespace TableItemFinder {
  export const ListAttr = 'data-list-id'
  export const ItemAttr = 'data-list-item'
  export function findItem(directoryId: DirectoryId, index: number) {
    const tbody = findContainer(directoryId)
    if (!tbody) return

    // Virtualized lists/grids only mount the visible window, and spacer rows
    // break nth-child indexing. Items carry their own data index instead.
    const virtual = tbody.dataset.virtualRowHeight != null || tbody.dataset.gridColumns != null
    const row = tbody.querySelector(
      virtual ? `[${ItemAttr}][data-index="${index}"]` : `[${ItemAttr}]:nth-child(${index + 1})`
    ) as HTMLElement | null

    if (!row) {
      console.warn(`Row at index ${index} not found in table "${directoryId}"`)
      return
    }

    return { tbody, row }
  }

  export function findContainer(directoryId: DirectoryId) {
    const container = document.querySelector(`[${ListAttr}="${directoryId}"]`) as HTMLElement | null
    if (!container) {
      console.warn(`Container with id "${directoryId}" not found`)
      return
    }
    return container
  }
}
