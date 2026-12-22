import { ShortcutWithHandler } from '@/lib/hooks/useShortcuts'
import { VimMovements } from '@common/VimMovements'
import { throttle } from '@common/throttle'
import { createResetSelection, directoryStore } from './directory'
import { DirectoryId } from './DirectoryBase'
import { getActiveDirectory, getBufferSelection, getFullPathForBuffer, selectBuffer } from './directoryPureHelpers'
import { directoryDerivedStores } from './directorySubscriptions'
import {
  buildSelectionRange,
  clampSelectionIndex,
  getMovementTarget,
  getPageMovementTarget,
  MovementDirection,
  SelectionGeometry,
} from './selectionGeometry'
import { VimShortcutHelper } from '../vim/VimShortcutHelper'

type ShortcutWithCommand = ShortcutWithHandler & { command: string }

type SelectionMode = 'move' | 'selectOnly' | 'add' | 'toggle' | 'remove'

const THROTTLE_DELAY = 0

function getGridColumns(directoryId: DirectoryId): number {
  const gridContainer = document.querySelector(`[data-list-id="${directoryId}"]`) as HTMLElement | null
  return Math.max(1, Number(gridContainer?.dataset.gridColumns ?? 1))
}

function getVisibleRowCount(directoryId: DirectoryId, geometry: SelectionGeometry): number {
  const listElement = document.querySelector(`[data-list-id="${directoryId}"]`) as HTMLElement | null
  if (!listElement) return 10

  const scrollContainer = (listElement.closest('[data-scroll-container]') as HTMLElement | null) ?? listElement

  if (geometry.viewMode === 'grid') {
    const itemHeight = Number(listElement.dataset.gridItemHeight) || 144
    const gap = Number(listElement.dataset.gridGap) || 12
    const padding = Number(listElement.dataset.gridPadding) || 0
    const viewportHeight = Math.max(1, scrollContainer.clientHeight - padding * 2)
    return Math.max(1, Math.floor((viewportHeight + gap) / (itemHeight + gap)))
  }

  const rowHeight = Number(listElement.dataset.virtualRowHeight) || 28
  const headerHeight = Number(listElement.dataset.headerHeight ?? 0)
  const viewportHeight = Math.max(1, scrollContainer.clientHeight - headerHeight)
  return Math.max(1, Math.floor(viewportHeight / rowHeight))
}

function getSelectionContext(directoryId?: DirectoryId) {
  const snapshot = directoryStore.getSnapshot()
  const state = getActiveDirectory(snapshot.context, directoryId)
  const activeDirectoryId = state.directoryId
  const filteredData = directoryDerivedStores.get(activeDirectoryId)?.getFilteredDirectoryData() ?? []
  const selection = getBufferSelection(snapshot.context, state)
  const fullPath = getFullPathForBuffer(state.directory)
  const vimBuffer = fullPath ? snapshot.context.vim.buffers[fullPath] : undefined
  const cursorLine = vimBuffer?.cursor.line ?? selection.last ?? 0
  const geometry: SelectionGeometry = {
    viewMode: state.viewMode,
    columns: state.viewMode === 'grid' ? getGridColumns(activeDirectoryId) : 1,
  }

  return {
    snapshot,
    state,
    directoryId: activeDirectoryId,
    filteredData,
    selection,
    cursorLine,
    geometry,
  }
}

function sendSelection({
  indexes,
  anchor,
  cursorLine,
  directoryId,
}: {
  indexes: Set<number>
  anchor: number | undefined
  cursorLine?: number
  directoryId: DirectoryId
}) {
  directoryStore.send({
    type: 'setSelection',
    indexes,
    last: anchor,
    cursorLine,
    directoryId,
  })
}

function delegateToPendingVimOperator(key: 'h' | 'j' | 'k' | 'l', e?: KeyboardEvent | React.KeyboardEvent): boolean {
  const vim = directoryStore.getSnapshot().context.vim
  if (!vim.pendingOperator && !vim.textObjectModifier) return false

  const movement = {
    h: VimMovements.h,
    j: VimMovements.j,
    k: VimMovements.k,
    l: VimMovements.l,
  }[key]
  VimShortcutHelper.createHandler(movement)(e as KeyboardEvent | undefined)
  return true
}

export const directorySelection = {
  // Selection helpers
  select: (
    index: number,
    event: React.MouseEvent | KeyboardEvent | undefined,
    _directoryId: DirectoryId | undefined
  ) => {
    const { directoryId, filteredData, selection, geometry } = getSelectionContext(_directoryId)
    const count = filteredData.length
    if (count === 0) return

    const target = clampSelectionIndex(index < 0 ? count + index : index, count)

    // Shift+click/range selection always grows from the same anchor. Repeating
    // Shift+click therefore expands or shrinks the range instead of moving it.
    const isShiftEvent =
      event &&
      event.shiftKey &&
      (!('key' in event) || (event.key !== 'G' && event.key !== 'g'))
    if (isShiftEvent && selection.last != null) {
      const anchor = clampSelectionIndex(selection.last, count)
      const indexes = buildSelectionRange(anchor, target, count, geometry)
      sendSelection({ indexes, anchor, cursorLine: target, directoryId })
      return
    }

    // Cmd/Ctrl+click toggles the clicked item while keeping the rest of the selection.
    const isToggleEvent = event && (event.metaKey || event.ctrlKey)
    if (isToggleEvent) {
      const indexes = new Set(selection.indexes)
      if (indexes.has(target)) indexes.delete(target)
      else indexes.add(target)
      sendSelection({ indexes, anchor: target, cursorLine: target, directoryId })
      return
    }

    sendSelection({
      indexes: new Set([target]),
      anchor: target,
      cursorLine: target,
      directoryId,
    })
  },

  getSelectionShortcuts: (): ShortcutWithCommand[] => {
    const commitSelectionAt = (
      targetIndex: number,
      mode: SelectionMode,
      e?: KeyboardEvent | React.KeyboardEvent
    ) => {
      const { selection, cursorLine, filteredData, directoryId } = getSelectionContext(undefined)
      const count = filteredData.length
      if (count === 0) {
        e?.preventDefault()
        return
      }

      const current = clampSelectionIndex(cursorLine, count)
      const target = clampSelectionIndex(targetIndex, count)

      // Plain movement only moves the focus; the selection is left untouched.
      if (mode === 'move') {
        directoryStore.trigger.setCursor({ cursor: { line: target }, directoryId })
        e?.preventDefault()
        return
      }

      const indexes = new Set(selection.indexes)
      let nextAnchor = selection.last != null ? clampSelectionIndex(selection.last, count) : current

      if (mode === 'selectOnly') {
        indexes.clear()
        indexes.add(target)
        nextAnchor = target
      } else if (mode === 'add') {
        // Add the traversed cells without clearing existing (possibly fragmented) selection.
        indexes.add(current)
        indexes.add(target)
        nextAnchor = target
      } else if (mode === 'toggle') {
        if (indexes.has(target)) indexes.delete(target)
        else indexes.add(target)
        nextAnchor = target
      } else if (mode === 'remove') {
        indexes.delete(current)
        indexes.delete(target)
        nextAnchor = target
      }

      sendSelection({
        indexes,
        anchor: nextAnchor,
        cursorLine: target,
        directoryId,
      })
      e?.preventDefault()
    }

    const moveByDirection = (
      direction: MovementDirection,
      mode: SelectionMode,
      e?: KeyboardEvent | React.KeyboardEvent
    ) => {
      const { cursorLine, filteredData, geometry } = getSelectionContext(undefined)
      const count = filteredData.length
      if (count === 0) {
        e?.preventDefault()
        return
      }
      const target = getMovementTarget(clampSelectionIndex(cursorLine, count), direction, count, geometry)
      if (target == null) {
        e?.preventDefault()
        return
      }
      commitSelectionAt(target, mode, e)
    }

    const moveByPage = (
      direction: 'up' | 'down',
      e?: KeyboardEvent | React.KeyboardEvent
    ) => {
      const { cursorLine, filteredData, geometry, directoryId } = getSelectionContext(undefined)
      const count = filteredData.length
      if (count === 0) {
        e?.preventDefault()
        return
      }
      const visibleRows = getVisibleRowCount(directoryId, geometry)
      const target = getPageMovementTarget(
        clampSelectionIndex(cursorLine, count),
        direction,
        count,
        geometry,
        visibleRows
      )
      if (target == null) {
        e?.preventDefault()
        return
      }
      commitSelectionAt(target, 'move', e)
    }

    const selectCurrent = (mode: SelectionMode) => (e?: KeyboardEvent | React.KeyboardEvent) => {
      const { cursorLine, filteredData } = getSelectionContext(undefined)
      if (filteredData.length === 0) {
        e?.preventDefault()
        return
      }
      commitSelectionAt(clampSelectionIndex(cursorLine, filteredData.length), mode, e)
    }

    const moveHandler =
      (
        key: 'h' | 'j' | 'k' | 'l',
        direction: MovementDirection,
        mode: SelectionMode
      ) =>
      (e: KeyboardEvent | React.KeyboardEvent | undefined) => {
        if (mode === 'move' && e && 'code' in e && e.code === `Key${key.toUpperCase()}`) {
          if (delegateToPendingVimOperator(key, e)) return
        }
        moveByDirection(direction, mode, e)
      }

    return [
      // Cmd+A: Select all without moving the cursor.
      {
        command: 'file_browser_select_all',
        code: [{ code: 'KeyA', metaKey: true }],
        handler: e => {
          const { filteredData, cursorLine, directoryId } = getSelectionContext(undefined)
          const count = filteredData.length
          const indexes = new Set<number>()
          for (let i = 0; i < count; i++) indexes.add(i)
          const cursor = count > 0 ? clampSelectionIndex(cursorLine, count) : 0
          sendSelection({
            indexes,
            anchor: count > 0 ? cursor : undefined,
            directoryId,
          })
          e?.preventDefault()
        },
        label: 'Select all items',
      },

      // Ctrl+Space: Toggle current item.
      {
        command: 'file_browser_toggle_selection',
        code: { code: 'Space', ctrlKey: true },
        handler: e => selectCurrent('toggle')(e),
        label: 'Toggle selection of current item',
      },

      // V: Set selection to current item only.
      {
        command: 'file_browser_select_current',
        code: { code: 'KeyV' },
        handler: e => selectCurrent('selectOnly')(e),
        label: 'Select only current item',
      },

      // J/ArrowDown: Move cursor down without changing selection.
      {
        command: 'file_browser_move_down',
        code: ['KeyJ', 'ArrowDown'],
        handler: throttle(moveHandler('j', 'down', 'move'), THROTTLE_DELAY),
        label: 'Move down',
      },

      // K/ArrowUp: Move cursor up without changing selection.
      {
        command: 'file_browser_move_up',
        code: ['KeyK', 'ArrowUp'],
        handler: throttle(moveHandler('k', 'up', 'move'), THROTTLE_DELAY),
        label: 'Move up',
      },

      // Shift+J/Shift+ArrowDown: Extend selection downward from the anchor.
      {
        command: 'file_browser_move_down_add',
        code: [
          { code: 'KeyJ', shiftKey: true },
          { code: 'ArrowDown', shiftKey: true },
        ],
        handler: throttle(moveHandler('j', 'down', 'add'), THROTTLE_DELAY),
        label: 'Extend selection down',
      },

      // Shift+K/Shift+ArrowUp: Extend selection upward from the anchor.
      {
        command: 'file_browser_move_up_add',
        code: [
          { code: 'KeyK', shiftKey: true },
          { code: 'ArrowUp', shiftKey: true },
        ],
        handler: throttle(moveHandler('k', 'up', 'add'), THROTTLE_DELAY),
        label: 'Extend selection up',
      },

      // H/ArrowLeft: Move cursor left in grid without changing selection.
      {
        command: 'file_browser_move_left',
        code: ['KeyH', 'ArrowLeft'],
        handler: throttle(moveHandler('h', 'left', 'move'), THROTTLE_DELAY),
        label: 'Move left',
      },

      // L/ArrowRight: Move cursor right in grid without changing selection.
      {
        command: 'file_browser_move_right',
        code: ['KeyL', 'ArrowRight'],
        handler: throttle(moveHandler('l', 'right', 'move'), THROTTLE_DELAY),
        label: 'Move right',
      },

      // Shift+H/Shift+ArrowLeft: Extend selection left from the anchor.
      {
        command: 'file_browser_move_left_add',
        code: [
          { code: 'KeyH', shiftKey: true },
          { code: 'ArrowLeft', shiftKey: true },
        ],
        handler: throttle(moveHandler('h', 'left', 'add'), THROTTLE_DELAY),
        label: 'Extend selection left',
      },

      // Shift+L/Shift+ArrowRight: Extend selection right from the anchor.
      {
        command: 'file_browser_move_right_add',
        code: [
          { code: 'KeyL', shiftKey: true },
          { code: 'ArrowRight', shiftKey: true },
        ],
        handler: throttle(moveHandler('l', 'right', 'add'), THROTTLE_DELAY),
        label: 'Extend selection right',
      },

      // Ctrl+J/Cmd+ArrowDown: Move down while removing the traversed items from selection.
      {
        command: 'file_browser_move_down_remove',
        code: [
          { code: 'KeyJ', ctrlKey: true },
          { code: 'ArrowDown', metaKey: true },
        ],
        handler: throttle(moveHandler('j', 'down', 'remove'), THROTTLE_DELAY),
        label: 'Move down and remove from selection',
      },

      // Ctrl+K/Cmd+ArrowUp: Move up while removing the traversed items from selection.
      {
        command: 'file_browser_move_up_remove',
        code: [
          { code: 'KeyK', ctrlKey: true },
          { code: 'ArrowUp', metaKey: true },
        ],
        handler: throttle(moveHandler('k', 'up', 'remove'), THROTTLE_DELAY),
        label: 'Move up and remove from selection',
      },

      // Ctrl+H/Cmd+ArrowLeft: Move left while removing the traversed items from selection.
      {
        command: 'file_browser_move_left_remove',
        code: [
          { code: 'KeyH', ctrlKey: true },
          { code: 'ArrowLeft', metaKey: true },
        ],
        handler: throttle(moveHandler('h', 'left', 'remove'), THROTTLE_DELAY),
        label: 'Move left and remove from selection',
      },

      // Ctrl+L/Cmd+ArrowRight: Move right while removing the traversed items from selection.
      {
        command: 'file_browser_move_right_remove',
        code: [
          { code: 'KeyL', ctrlKey: true },
          { code: 'ArrowRight', metaKey: true },
        ],
        handler: throttle(moveHandler('l', 'right', 'remove'), THROTTLE_DELAY),
        label: 'Move right and remove from selection',
      },

      // Shift+G: Go to last item (selection follows cursor).
      {
        command: 'file_browser_go_last',
        code: { code: 'KeyG', shiftKey: true },
        handler: e => {
          const { state, filteredData } = getSelectionContext(undefined)
          directoryStore.trigger.setCursor({
            cursor: { line: Math.max(0, filteredData.length - 1) },
            directoryId: state.directoryId,
          })
          e?.preventDefault()
        },
        label: 'Go to last item',
      },

      // Ctrl+D: Page down.
      {
        command: 'file_browser_page_down',
        code: { code: 'KeyD', ctrlKey: true },
        handler: throttle(e => moveByPage('down', e), THROTTLE_DELAY),
        label: 'Page down',
      },

      // Ctrl+U: Page up.
      {
        command: 'file_browser_page_up',
        code: { code: 'KeyU', ctrlKey: true },
        handler: throttle(e => moveByPage('up', e), THROTTLE_DELAY),
        label: 'Page up',
      },
    ]
  },

  resetSelection: (directoryId: DirectoryId | undefined) => {
    const { directoryId: activeId } = getSelectionContext(directoryId)
    const s = createResetSelection()
    directoryStore.send({ type: 'setSelection', directoryId: activeId, ...s })
  },

  isSelected: (index: number, directoryId: DirectoryId) => {
    const active = getActiveDirectory(directoryStore.getSnapshot().context, directoryId)
    const selection = getBufferSelection(directoryStore.getSnapshot().context, active)
    return selection.indexes.has(index)
  },

  selectManually: (index: number, directoryId: DirectoryId | undefined) => {
    directoryStore.send({ type: 'selectManually', index, directoryId })
  },

  setSelection: (h: number | ((s: number) => number), directoryId: DirectoryId) => {
    const { selection, cursorLine, filteredData, directoryId: activeId } = getSelectionContext(directoryId)
    const current =
      selection.indexes.size > 0
        ? clampSelectionIndex(cursorLine ?? selection.last ?? 0, Math.max(1, filteredData.length))
        : 0
    const next = typeof h === 'number' ? h : h(current)
    const target = clampSelectionIndex(next, Math.max(1, filteredData.length))
    sendSelection({
      indexes: new Set([target]),
      anchor: target,
      cursorLine: target,
      directoryId: activeId,
    })
  },

  getSelectedItemsOrCurrent: (directoryId: DirectoryId | undefined) => {
    const snapshot = directoryStore.getSnapshot()
    const active = getActiveDirectory(snapshot.context, directoryId)
    const buffer = selectBuffer(snapshot.context, active.directoryId)
    if (!buffer) return undefined

    const selectedIndexes = buffer.selection.indexes
    let result = [...selectedIndexes].map(i => buffer.items[i]).filter(i => i?.type === 'real')
    if (result.length === 0) {
      const item = buffer.items[buffer.cursor.line]
      if (!item || item.type !== 'real') return undefined
      result = [item]
    }

    return {
      directoryId: active.directoryId,
      items: result.map(item => item.item),
    }
  },
}
