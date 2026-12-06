import { useMemo } from 'react'
import type { ColumnDef } from './table-types'
import { FastIdentity } from '@common/FastIdentity'

export type TableMetadata<T> = ReturnType<typeof useTable<T>>

export type UseTableOptions<T> = {
  columns: ColumnDef<T>[]
  data: T[]
  /**
   * Only build row cells for this slice of `data`. `data` itself stays whole so
   * selection, context menus and keyboard handling keep working on every item.
   */
  range?: { start: number; end: number }
}

export function useTable<T>(opts: UseTableOptions<T>) {
  const { columns: cols, data, range } = opts
  const headers = useMemo(() => {
    return cols.map(col => {
      const value = resolveColumnHeaderValue(col)

      return {
        value,
        id: columnId(col),
        sortKey: columnSortKey(col),
        size: col.size,
        minSize: col.minSize,
      }
    })
  }, [cols])

  const start = Math.min(range?.start ?? 0, data.length)
  const end = Math.min(range?.end ?? data.length, data.length)

  const rows = useMemo(() => {
    return data.slice(start, end).map((item, sliceIdx) => {
      const idx = start + sliceIdx
      return {
        cells: cols.map((col, colIdx) => {
          const value = resolveColumnCellValue(col, item, idx)
          return {
            value,
            id: headers[colIdx].id,
          }
        }),
        id: getId(item),
      }
    })
  }, [data, cols, headers, start, end])

  return {
    headers,
    rows,
    data,
    start,
    end,
  }
}

function resolveColumnHeaderValue<T>(col: ColumnDef<T>) {
  if (col.header != null) return col.header
  return 'N/A'
}

function resolveColumnCellValue<T>(col: ColumnDef<T>, item: T, idx: number) {
  return col.cell(item, { index: idx })
}

function columnId<T>(col: ColumnDef<T>) {
  return col.id
}

export function columnSortKey<T>(col: ColumnDef<T>) {
  if (col.sortKey) return col.sortKey
  if (col.id) return col.id
  return undefined
}

const getId = FastIdentity.create()
