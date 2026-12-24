import { memo, useRef } from 'react'
import { useSelector } from '@xstate/store/react'
import { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { useDirectoryContext } from '@/features/file-browser/DirectoryContext'
import { directoryDerivedStores } from '../../directoryStore/directorySubscriptions'
import { directoryStore, useRowState } from '../../directoryStore/directory'
import { directoryHelpers } from '../../directoryStore/directory'
import { ContextMenu, useContextMenu } from '@/lib/components/context-menu'
import { FileTableRowContextMenu } from '../../FileTableRowContextMenu'
import { DerivedDirectoryItem, DirectoryId, RealDirectoryItem } from '../../directoryStore/DirectoryBase'
import { cn } from '@/lib/functions/clsx'
import { fileDragDropStore } from '../../fileDragDrop'
import { CheckIcon, FolderIcon } from 'lucide-react'
import { fileBrowserListItemProps } from '../../fileBrowserListItemProps'
import { SpreadsheetThumbnail } from './SpreadSheetThumbnail'
import { PDFThumbnail } from './PDFThumbnail'
import { ImageThumbnail } from './ImageThumbnail'
import { BaseThumbnail } from './BaseThumbnail'
import { fileBrowserListContainerProps } from '../../fileBrowserListContainerProps'
import { VideoThumbnail } from './VideoThumbnail'
import { AppIconThumbnail } from './AppIconThumbnail'
import { useClipboardState } from '../../useClipboardState'
import { useVirtualGrid } from '@/lib/libs/table/useVirtualGrid'
import {
  GRID_GAP,
  GRID_ITEM_HEIGHT,
  GRID_MIN_ITEM_WIDTH,
  GRID_PADDING,
  GRID_VIRTUAL_OVERSCAN_ROWS,
} from '../../config/gridLayout'

/*
 * SIMPLIFICATIONS:
 * Grid view can't have vim item
 *
 * */

type GridItemProps = {
  item: RealDirectoryItem
  index: number
  directoryId: DirectoryId
  onContextMenu: (e: React.MouseEvent, item: { item: DerivedDirectoryItem; index: number }) => void
}

const GridItem = memo(function GridItem({ item, index, directoryId, onContextMenu }: GridItemProps) {
  const { isSelected, isCursor } = useRowState(index, directoryId)

  const isDragOverThisRow = useSelector(
    fileDragDropStore,
    s => s.context.dragOverDirectoryId === directoryId && s.context.dragOverRowIdx === index && item.item.type === 'dir'
  )

  const fullPath = directoryHelpers.getFullPathForItem(item.item, directoryId)
  const clipboardState = useClipboardState(item)

  return (
    <div
      className={cn(
        'group relative flex flex-col rounded-lg border border-base-300 hover:bg-base-200 cursor-pointer transition-colors select-none overflow-hidden h-36',
        isSelected && 'ring-2 ring-primary/50',
        isDragOverThisRow && 'bg-primary/20 ring-2 ring-primary',
        // Cursor is only an outline. Selection is the overlay + check badge,
        // so a cursor-only item never looks selected.
        isCursor && 'ring-2 ring-primary ring-offset-2 ring-offset-base-100',
        clipboardState?.isCut && 'opacity-50',
        clipboardState && !clipboardState.isCut && 'ring-2 ring-info/50'
      )}
      data-index={index}
      data-list-item
      data-grid-item
      {...fileBrowserListItemProps({
        item,
        index,
        directoryId,
        onContextMenu,
      })}
    >
      <div className="h-[82%] w-full">
        <FileThumbnail item={item.item} fullPath={fullPath} />
      </div>
      <div className="h-[18%] w-full flex flex-col items-center justify-center px-2 py-1">
        <div className="text-xs text-center w-full truncate" title={item.item.name}>
          {item.item.name}
        </div>
        {/* {item.sizeStr && item.type === "file" && ( */}
        {/*   <div className="text-[10px] text-base-content/60">{item.sizeStr}</div> */}
        {/* )} */}
      </div>
      {isSelected && (
        <>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 bg-primary/15" />
          <div
            aria-label="Selected"
            className="pointer-events-none absolute right-1.5 top-1.5 z-20 flex size-5 items-center justify-center rounded-full bg-primary text-primary-content shadow-sm ring-2 ring-base-100"
          >
            <CheckIcon className="size-3 stroke-[3]" />
          </div>
        </>
      )}
    </div>
  )
})

/**
 * Keep the thumbnail subtree stable when only the row's selection/cursor state
 * changes. Without this, moving the cursor across a grid re-renders the image,
 * video, PDF iframe or spreadsheet preview for every item it passes.
 */
const FileThumbnail = memo(function FileThumbnail({
  item,
  fullPath,
}: {
  item: GetFilesAndFoldersInDirectoryItem
  fullPath: string
}) {
  if (item.type === 'dir') {
    const isApp = item.name.endsWith('.app')

    if (isApp) {
      return <AppIconThumbnail item={item} fullPath={fullPath} />
    }

    return (
      <div className="w-full h-full flex items-center justify-center">
        <FolderIcon className="w-12 h-12 text-primary" />
      </div>
    )
  }

  if (item.category === 'image') {
    return <ImageThumbnail item={item} fullPath={fullPath} />
  }

  if (item.category === 'video') {
    return <VideoThumbnail item={item} fullPath={fullPath} />
  }

  if (item.ext === '.pdf') {
    return <PDFThumbnail fullPath={fullPath} />
  }

  if (item.category === 'spreadsheet') {
    return <SpreadsheetThumbnail fullPath={fullPath} />
  }

  return <BaseThumbnail item={item} fullPath={fullPath} />
})

export const FileGridView = memo(function FileGridView() {
  const context = useDirectoryContext()
  const directoryId = context.directoryId
  const filteredDirectoryData = directoryDerivedStores.get(context.directoryId)!.useFilteredDirectoryData()

  const contextMenu = useContextMenu<{ item: DerivedDirectoryItem; index: number } | undefined>()

  const directory = useSelector(directoryStore, state =>
    state.context.directoriesById[directoryId] ? state.context.directoriesById[directoryId].directory : null
  )

  const isDragOver = useSelector(fileDragDropStore, s => s.context.dragOverDirectoryId === directoryId)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const grid = useVirtualGrid({
    count: filteredDirectoryData.length,
    minItemWidth: GRID_MIN_ITEM_WIDTH,
    itemHeight: GRID_ITEM_HEIGHT,
    gap: GRID_GAP,
    padding: GRID_PADDING,
    overscanRows: GRID_VIRTUAL_OVERSCAN_ROWS,
    enabled: directory != null,
    scrollRef: scrollContainerRef,
  })

  if (!directory) {
    return null
  }

  // Whole rows only: spacer divs replace the rows outside the window so the
  // scrollbar keeps the height of the full grid.
  const rowHeight = GRID_ITEM_HEIGHT + GRID_GAP
  const startIndex = grid.startRow * grid.columns
  const endIndex = Math.min(filteredDirectoryData.length, grid.endRow * grid.columns)
  const visibleItems = filteredDirectoryData.slice(startIndex, endIndex)
  const topSpacer = grid.startRow * rowHeight
  const bottomSpacer = (grid.totalRows - grid.endRow) * rowHeight

  return (
    <>
      {contextMenu.item && (
        <ContextMenu menu={contextMenu}>
          <FileTableRowContextMenu
            close={contextMenu.close}
            tableData={filteredDirectoryData}
            state={contextMenu.item}
          />
        </ContextMenu>
      )}

      <div
        ref={scrollContainerRef}
        data-list-id={directoryId}
        data-scroll-container
        data-grid-columns={grid.columns}
        data-grid-count={filteredDirectoryData.length}
        data-grid-item-height={GRID_ITEM_HEIGHT}
        data-grid-gap={GRID_GAP}
        data-grid-padding={GRID_PADDING}
        className={cn('h-full overflow-auto p-4', isDragOver && 'ring-2 ring-primary ring-inset')}
        {...fileBrowserListContainerProps({
          directoryId,
          directory,
          onContextMenu: contextMenu.onRightClick,
          data: filteredDirectoryData,
        })}
      >
        {topSpacer > 0 && <div aria-hidden="true" style={{ height: topSpacer }} />}
        <div data-grid className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {visibleItems.map((item, localIdx) => (
            <GridItem
              key={
                item.type === 'real'
                  ? `${item.item.fullPath ?? item.item.name}:${item.item.modifiedTimestamp ?? 'unknown'}`
                  : `str:${item.id}`
              }
              item={item as RealDirectoryItem} // Grid view can't have vim item
              index={startIndex + localIdx}
              directoryId={directoryId}
              onContextMenu={contextMenu.onRightClick}
            />
          ))}
        </div>
        {bottomSpacer > 0 && <div aria-hidden="true" style={{ height: bottomSpacer }} />}
      </div>
    </>
  )
})
