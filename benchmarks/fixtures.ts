/**
 * Shared fixtures for the large-folder benchmarks.
 *
 * The benchmark suite is intentionally independent from the app's test suite:
 * it uses real directories for the backend and plain generated items for the
 * frontend, so the numbers stay comparable between runs.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import type { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { getCategoryFromExtension } from '@common/file-category'
import { formatFileSize } from '@common/file-size'

const EXTENSIONS = ['txt', 'ts', 'tsx', 'png', 'jpg', 'pdf', 'mp4', 'mp3', 'zip', 'json', 'csv', 'md']

const DEFAULT_SIZES = [1_000, 5_000, 10_000]

/** Read benchmark sizes from KODA_BENCH_SIZES (comma separated), e.g. `KODA_BENCH_SIZES=10000`. */
export function readSizes(fallback: number[] = DEFAULT_SIZES): number[] {
  const raw = process.env.KODA_BENCH_SIZES
  if (!raw) return fallback
  const sizes = raw
    .split(',')
    .map(value => Number.parseInt(value.trim(), 10))
    .filter(value => Number.isFinite(value) && value > 0)
  return sizes.length > 0 ? sizes : fallback
}

/** Every 10th generated entry is a folder, like a typical working directory. */
export function isFolderIndex(index: number): boolean {
  return index % 10 === 0
}

export function entryName(index: number, folder: boolean): string {
  const suffix = folder ? '' : `.${EXTENSIONS[index % EXTENSIONS.length]}`
  return `bench-${String(index).padStart(6, '0')}${suffix}`
}

/** Create `count` real entries in `dir`. Returns the created file paths. */
export async function createDirectoryEntries(dir: string, count: number): Promise<string[]> {
  await fs.mkdir(dir, { recursive: true })

  const created: string[] = []
  const batchSize = 200
  for (let offset = 0; offset < count; offset += batchSize) {
    const batch: Promise<void>[] = []
    for (let index = offset; index < Math.min(offset + batchSize, count); index++) {
      const folder = isFolderIndex(index)
      const fullPath = path.join(dir, entryName(index, folder))
      created.push(fullPath)
      batch.push(folder ? fs.mkdir(fullPath, { recursive: true }) : fs.writeFile(fullPath, 'benchmark'))
    }
    await Promise.all(batch)
  }
  return created
}

const BASE_TIMESTAMP = Date.UTC(2024, 0, 1)

/** Generate directory items with the same shape the backend returns. */
export function makeDirectoryItems(count: number): GetFilesAndFoldersInDirectoryItem[] {
  return Array.from({ length: count }, (_, index) => {
    const folder = isFolderIndex(index)
    const name = entryName(index, folder)
    const ext = folder ? '' : name.slice(name.lastIndexOf('.'))
    const size = folder ? null : ((index * 7919) % 5_000_000) + 1
    const modifiedTimestamp = BASE_TIMESTAMP + index * 60_000

    return {
      type: folder ? 'dir' : 'file',
      name,
      ext,
      category: folder ? 'folder' : getCategoryFromExtension(ext),
      size,
      sizeStr: folder ? '--' : formatFileSize(size),
      modifiedTimestamp,
      modifiedAt: new Date(modifiedTimestamp).toISOString(),
      permissions: 'rw-r--r--',
    }
  })
}

/** A fresh array of fresh item objects, like the one IPC deserialization produces. */
export function cloneItems(items: GetFilesAndFoldersInDirectoryItem[]): GetFilesAndFoldersInDirectoryItem[] {
  return items.map(item => ({ ...item }))
}

/** Attach the full paths the frontend cache normally adds. */
export function withFullPaths(
  items: GetFilesAndFoldersInDirectoryItem[],
  dir: string
): GetFilesAndFoldersInDirectoryItem[] {
  return items.map(item => ({ ...item, fullPath: `${dir}/${item.name}` }))
}
