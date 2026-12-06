// @vitest-environment happy-dom
/**
 * Rendering benchmarks for the file table.
 *
 * Mounts the real `FileBrowserTable` with mocked IPC data and measures how
 * long the list takes to appear. This is the part that virtualization or
 * windowing would improve.
 *
 * Run with:
 *   npm run bench:render
 *   KODA_BENCH_SIZES=10000 npm run bench:render
 */
import { beforeAll, bench, describe, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { makeDirectoryItems, readSizes, withFullPaths } from './fixtures'
import { fakeElectronState } from './mock-electron'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// happy-dom has no IndexedDB. The video thumbnail cache opens a database at
// module load; a no-op handle is enough for the table benchmarks.
vi.hoisted(() => {
  if (!('indexedDB' in globalThis)) {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: { open: () => ({}) },
      configurable: true,
    })
  }
})

const BENCH_DIR = '/Users/test/bench'

vi.mock('@/getWindowElectron', async () => {
  const mock = await import('./mock-electron')
  return {
    getWindowElectron: () => mock.fakeElectronApi,
    homeDirectory: '/Users/test',
    windowArgs: { homeDir: '/Users/test', isSelectAppMode: false },
  }
})

import { directoryStore } from '@/features/file-browser/directoryStore/directory'
import { directoryHelpers } from '@/features/file-browser/directoryStore/directoryHelpers'
import type { DirectoryId } from '@/features/file-browser/directoryStore/DirectoryBase'
import { DirectoryContextProvider } from '@/features/file-browser/DirectoryContext'
import { FileBrowserTable } from '@/features/file-browser/FileBrowserTable'

const DIR_ID = 'bench' as DirectoryId
const SIZES = readSizes()
const LARGEST = Math.max(...SIZES)

const baseItems = new Map<number, GetFilesAndFoldersInDirectoryItem[]>()
for (const size of SIZES) {
  baseItems.set(size, withFullPaths(makeDirectoryItems(size), BENCH_DIR))
}

beforeAll(async () => {
  fakeElectronState.directories.set(BENCH_DIR, baseItems.get(LARGEST)!)
  directoryStore.trigger.initDirectories({
    directories: [{ id: DIR_ID, type: 'path', fullPath: BENCH_DIR }],
    activeDirectoryId: DIR_ID,
  })
  await directoryHelpers.reload(DIR_ID)
})

describe('file table rendering', () => {
  for (const size of SIZES) {
    bench(
      `mount + unmount the table (${size.toLocaleString()} rows)`,
      async () => {
        const container = document.createElement('div')
        document.body.appendChild(container)
        const root = createRoot(container)

        await act(async () => {
          root.render(
            <DirectoryContextProvider directoryId={DIR_ID}>
              <FileBrowserTable />
            </DirectoryContextProvider>
          )
        })
        await act(async () => {
          root.unmount()
        })

        container.remove()
      },
      {
        setup: async () => {
          fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
          await directoryHelpers.reload(DIR_ID)
        },
        iterations: size >= LARGEST ? 3 : 5,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})
