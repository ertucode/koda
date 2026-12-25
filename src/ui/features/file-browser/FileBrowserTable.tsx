import { ChevronDownIcon, ChevronUpIcon, Loader2Icon, RefreshCwIcon, Settings2Icon } from 'lucide-react'
import { ContextMenu, useContextMenu } from '../../lib/components/context-menu'
import { clsx, cn } from '../../lib/functions/clsx'
import { useTable } from '../../lib/libs/table/useTable'
import { useVirtualRows } from '../../lib/libs/table/useVirtualRows'
import { memo, useEffect, useMemo, useRef } from 'react'
import { TABLE_HEADER_HEIGHT, TABLE_ROW_HEIGHT, TABLE_VIRTUAL_OVERSCAN } from './config/tableLayout'
import { useSelector } from '@xstate/store/react'
import {
  directoryHelpers,
  directoryStore,
  selectLoading,
  selectDirectory,
  selectViewMode,
  selectError,
  useRowState,
} from '@/features/file-browser/directoryStore/directory'
import { FileTableRowContextMenu } from '@/features/file-browser/FileTableRowContextMenu'
import { useDirectoryContext } from '@/features/file-browser/DirectoryContext'
import { createColumns } from './config/columns'
import { tagsStore, selectFileTags } from './tags'
import { useDebounce } from '@/lib/hooks/useDebounce'
import { useDragOverThisRow } from './fileDragDrop'
import { DerivedDirectoryItem, DirectoryId } from './directoryStore/DirectoryBase'
import { directoryDerivedStores } from './directoryStore/directorySubscriptions'
import { FileGridView } from './components/fileGridView/FileGridView'
import { fileBrowserListItemProps } from './fileBrowserListItemProps'
import { fileBrowserListContainerProps } from './fileBrowserListContainerProps'
import { ColumnHeaderContextMenu } from './components/ColumnHeaderContextMenu'
import { columnPreferencesStore, resolveGlobalOrPathSort, selectEffectivePreferences } from './columnPreferences'
import { sortNames } from './schemas'
import { Alert } from '@/lib/components/alert'
import { errorResponseToMessage, GenericError } from '@common/GenericError'
import { getWindowElectron } from '@/getWindowElectron'
import { Button } from '@/lib/components/button'
import { VimCursor } from './vim/VimCursor'
import { getInsertBuffer } from './directoryStore/directoryPureHelpers'
import { VimFuzzyHighlight } from './vim/VimFuzzyHighlight'
import { useClipboardState } from './useClipboardState'

const EMPTY_RANGE = { start: 0, end: 0 }

export type TableContextMenuProps<T> = {
  item: T
  close: () => void
  tableData: T[]
}

export const FileBrowserTable = memo(function FileBrowserTable() {
  const context = useDirectoryContext()
  const directoryId = context.directoryId
  const filteredDirectoryData = directoryDerivedStores.get(context.directoryId)!.useFilteredDirectoryData()
  const viewMode = useSelector(directoryStore, selectViewMode(directoryId))
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const virtualRange = useVirtualRows({
    count: filteredDirectoryData.length,
    rowHeight: TABLE_ROW_HEIGHT,
    headerHeight: TABLE_HEADER_HEIGHT,
    overscan: TABLE_VIRTUAL_OVERSCAN,
    enabled: viewMode === 'list',
    scrollRef: scrollContainerRef,
  })
  const directoryType = useSelector(directoryStore, d => d.context.directoriesById[directoryId].directory.type)

  const fileTags = useSelector(tagsStore, selectFileTags)

  const directory = useSelector(directoryStore, selectDirectory(directoryId))

  const directoryPath = directory?.type === 'path' ? directory.fullPath : ''

  const columnPreferences = useSelector(columnPreferencesStore, selectEffectivePreferences(directoryPath))

  const insertBuffer = useSelector(
    directoryStore,
    s => getInsertBuffer(s.context, directoryId),
    (a, b) => {
      if (a && b) return a.cursor.line === b.cursor.line
      return a === b
    }
  )

  const allColumns = useMemo(() => {
    return createColumns({
      fileTags,
      getFullPath: n => directoryHelpers.getFullPath(n, context.directoryId),
      directoryId: context.directoryId,
      directoryType,
      isInsert: (index: number) => insertBuffer?.cursor.line === index,
    })
  }, [fileTags, insertBuffer])

  // Apply column preferences: reorder and filter columns
  const columns = useMemo(() => {
    if (!columnPreferences || columnPreferences.length === 0) {
      return allColumns
    }

    const prefMap = new Map(columnPreferences.map(p => [p.id, p]))
    const columnIds = allColumns.map(col => col.id.toString())

    // Create ordered list based on preferences
    const ordered: typeof allColumns = []

    // First, add columns in preference order
    columnPreferences.forEach(pref => {
      if (!pref.visible) return // Skip hidden columns
      const colIndex = columnIds.indexOf(pref.id)
      if (colIndex !== -1) {
        ordered.push(allColumns[colIndex])
      }
    })

    // Then add any new columns not in preferences
    allColumns.forEach(col => {
      const id = col.id.toString()
      if (!prefMap.has(id)) {
        ordered.push(col)
      }
    })

    return ordered
  }, [allColumns, columnPreferences])

  const sort = directoryDerivedStores.get(directoryId)!.useSort()

  const table = useTable({
    columns,
    data: filteredDirectoryData,
    range: viewMode === 'list' ? virtualRange : EMPTY_RANGE,
  })
  const minimumTableWidth = table.headers.reduce((width, header) => width + (header.size ?? header.minSize ?? 0), 0)
  const contextMenu = useContextMenu<{ item: DerivedDirectoryItem; index: number } | undefined>()
  useEffect(() => {
    return directoryStore.on('showContextMenu', ({ element, item, directoryId: dId }) => {
      if (dId !== directoryId) return
      contextMenu.showWithElement(element, item)
    }).unsubscribe
  }, [directoryId, contextMenu])

  const headerContextMenu = useContextMenu<null>()

  const error = useSelector(directoryStore, selectError(directoryId))

  if (error) {
    return <ErrorView error={error} directoryId={directoryId} />
  }

  // If grid view is selected, render the grid view component
  if (viewMode === 'grid') {
    return (
      <>
        <LoadingOverlay />
        <FileGridView />
      </>
    )
  }

  const topPad = table.start * TABLE_ROW_HEIGHT
  const bottomPad = Math.max(0, (table.data.length - table.end) * TABLE_ROW_HEIGHT)

  return (
    <>
      {contextMenu.isOpen && (
        <ContextMenu menu={contextMenu}>
          <FileTableRowContextMenu state={contextMenu.item} close={contextMenu.close} tableData={table.data} />
        </ContextMenu>
      )}

      {headerContextMenu.isOpen && (
        <ContextMenu menu={headerContextMenu}>
          <ColumnHeaderContextMenu
            columns={allColumns}
            directoryPath={directory?.type === 'path' ? directory.fullPath : ''}
          />
        </ContextMenu>
      )}

      <div
        ref={scrollContainerRef}
        className={clsx('relative h-full w-full min-h-0 overflow-auto rounded-none border-none')}
        data-scroll-container
        {...fileBrowserListContainerProps({
          directoryId,
          directory,
          onContextMenu: contextMenu.onRightClick,
          data: table.data,
        })}
      >
        <VimCursor />
        <VimFuzzyHighlight />
        <LoadingOverlay />
        <table
          className="w-full table table-virtual-zebra table-xs rounded-none overflow-hidden table-fixed"
          style={{ minWidth: minimumTableWidth }}
        >
          <thead>
            <tr>
              {table.headers.map(header => {
                const handleHeaderClick = () => {
                  const basedOn = resolveGlobalOrPathSort(directoryPath)
                  if (header.sortKey == null) {
                    directoryStore.send({
                      type: 'setLocalSort',
                      sort: {
                        basedOn,
                        actual: {
                          by: undefined,
                          order: !sort?.by ? 'asc' : 'desc',
                        },
                      },
                      directoryId,
                    })
                    return
                  }
                  const p = sortNames.safeParse(header.sortKey)
                  if (p.success) {
                    const newSort = {
                      basedOn,
                      actual: {
                        by: p.data,
                        order:
                          sort?.by === p.data || (!p.data && !sort?.by)
                            ? sort?.order === 'asc'
                              ? 'desc'
                              : 'asc'
                            : 'asc',
                      },
                    } as const
                    directoryStore.send({
                      type: 'setLocalSort',
                      sort: newSort,
                      directoryId,
                    })
                  }
                }

                return (
                  <th
                    key={header.id}
                    onClick={handleHeaderClick}
                    onContextMenu={e => {
                      e.preventDefault()
                      headerContextMenu.onRightClick(e, null)
                    }}
                    style={{
                      width: header.size,
                      maxWidth: header.size,
                      minWidth: header.minSize ?? header.size,
                    }}
                  >
                    <div className="flex items-center gap-1">
                      <span className="whitespace-nowrap overflow-hidden text-ellipsis max-w-full">{header.value}</span>

                      {sort?.by === header.sortKey &&
                        (sort?.order === 'asc' ? (
                          <ChevronDownIcon className="size-4 stroke-[3]" />
                        ) : (
                          <ChevronUpIcon className="size-4 stroke-[3]" />
                        ))}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody
            data-list-id={context.directoryId}
            data-virtual-row-height={TABLE_ROW_HEIGHT}
            data-header-height={TABLE_HEADER_HEIGHT}
            data-row-count={table.data.length}
            tabIndex={0}
            className="focus-visible:outline-none"
          >
            {topPad > 0 && <VirtualSpacer height={topPad} columns={columns.length} />}
            {table.rows.map((row, localIdx) => {
              const idx = table.start + localIdx
              return (
                <TableRow
                  key={row.id}
                  row={row}
                  index={idx}
                  directoryId={directoryId}
                  item={table.data[idx]}
                  onContextMenu={contextMenu.onRightClick}
                />
              )
            })}
            {bottomPad > 0 && <VirtualSpacer height={bottomPad} columns={columns.length} />}
          </tbody>
        </table>
      </div>
    </>
  )
})

function VirtualSpacer({ height, columns }: { height: number; columns: number }) {
  return (
    <tr aria-hidden="true" style={{ height }}>
      <td colSpan={columns} style={{ padding: 0, border: 0 }} />
    </tr>
  )
}

type TableRowProps = {
  row: {
    cells: Array<{
      value: React.ReactNode
      id: string | number
      size?: number
    }>
    id: number
  }
  index: number
  directoryId: DirectoryId
  item: DerivedDirectoryItem
  onContextMenu: (e: React.MouseEvent, item: { item: DerivedDirectoryItem; index: number }) => void
}

/**
 * Memoized table row component that subscribes only to its own selection state.
 * This prevents unnecessary rerenders when other rows are selected/deselected,
 * significantly improving performance in directories with 300+ items.
 */
const TableRow = memo(function TableRow({ row, index, directoryId, item, onContextMenu }: TableRowProps) {
  const { isSelected, isCursor, isPrevSelected, isNextSelected } = useRowState(index, directoryId)
  const isDragOverThisRow = useDragOverThisRow(item, index, directoryId)
  const clipboardState = useClipboardState(item)

  const rowProps =
    item.type === 'real' ? fileBrowserListItemProps({ item: item, index, directoryId, onContextMenu }) : undefined

  return (
    <tr
      key={row.id}
      className={cn(
        'select-none',
        isSelected &&
          cn(
            'bg-finder text-finder-content row-selected [&_.file-name-parent-path]:text-finder-content/70',
            !isPrevSelected && '[&>td:first-child]:rounded-tl-md [&>td:last-child]:rounded-tr-md',
            !isNextSelected && '[&>td:first-child]:rounded-bl-md [&>td:last-child]:rounded-br-md'
          ),
        isDragOverThisRow && 'bg-primary/20 ring-1 ring-primary ring-inset row-drag-over',
        clipboardState?.isCut && 'opacity-50',
        clipboardState && !clipboardState.isCut && 'ring-1 ring-inset ring-info/50',
        // Cursor takes precedence over selection and uses its own dark blue color.
        isCursor &&
          'bg-finder-cursor text-white row-cursor [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md'
      )}
      style={{ height: TABLE_ROW_HEIGHT }}
      data-index={index}
      data-zebra={index % 2 === 1}
      data-list-item
      {...rowProps}
    >
      {row.cells.map(cell => {
        return <td key={cell.id}>{cell.value}</td>
      })}
    </tr>
  )
})

function LoadingOverlay() {
  const directoryId = useDirectoryContext().directoryId
  const _loading = useSelector(directoryStore, selectLoading(directoryId))

  const loading = useDebounce(_loading, 100)

  if (!loading) return null

  return (
    <div className="flex flex-col items-center justify-center absolute inset-0">
      <Loader2Icon className="size-8 stroke-current" />
    </div>
  )
}

function ErrorView({ error, directoryId }: { error: GenericError; directoryId: DirectoryId }) {
  const str = errorResponseToMessage(error)

  if (str.startsWith('EPERM')) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3">
        <p className="text-sm opacity-80">
          To access this file or folder, Koda needs Full Disk Access permission. You can grant this permission in System
          Settings.
        </p>

        <div className="flex gap-3">
          <Button className="btn-secondary" onClick={() => directoryHelpers.reload(directoryId)} icon={RefreshCwIcon}>
            Reload
          </Button>
          <Button
            className="btn-primary"
            autoFocus
            onClick={() => {
              getWindowElectron().openShell('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles')
            }}
            icon={Settings2Icon}
          >
            Open System Settings
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center h-full">
      <Alert>{str}</Alert>
    </div>
  )
}
