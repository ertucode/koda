// @vitest-environment happy-dom
/**
 * Rendering benchmarks for the file table and grid.
 *
 * Mounts the real `FileBrowserTable` with mocked IPC data and measures how
 * long the list and grid take to appear, plus the cost of shifting the visible
 * window while scrolling.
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

const VIEWPORT_WIDTH = 1200
const VIEWPORT_HEIGHT = 800

// happy-dom does not do layout. Give the file list's scroll container a
// viewport and a scroll height so the virtualizers mount a realistic window
// instead of collapsing to the overscan-only fallback.
Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute('data-scroll-container') ? VIEWPORT_WIDTH : 0
  },
})
Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute('data-scroll-container') ? VIEWPORT_HEIGHT : 0
  },
})
Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute('data-scroll-container') ? 10_000_000 : 0
  },
})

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

// happy-dom cannot navigate the file:// iframe used by the real PDF
// thumbnail; the mount cost that matters here is React/DOM, not the PDF
// viewer.
vi.mock('@/features/file-browser/components/fileGridView/PDFThumbnail', () => ({
  PDFThumbnail: () => null,
}))

import { directoryStore } from '@/features/file-browser/directoryStore/directory'
import { directoryHelpers } from '@/features/file-browser/directoryStore/directoryHelpers'
import type { DirectoryId } from '@/features/file-browser/directoryStore/DirectoryBase'
import { DirectoryContextProvider } from '@/features/file-browser/DirectoryContext'
import { FileBrowserTable } from '@/features/file-browser/FileBrowserTable'

const DIR_ID = 'bench' as DirectoryId
const GRID_DIR_ID = 'bench-grid' as DirectoryId
const SIZES = readSizes()
const LARGEST = Math.max(...SIZES)

const baseItems = new Map<number, GetFilesAndFoldersInDirectoryItem[]>()
for (const size of SIZES) {
  baseItems.set(size, withFullPaths(makeDirectoryItems(size), BENCH_DIR))
}

beforeAll(async () => {
  fakeElectronState.directories.set(BENCH_DIR, baseItems.get(LARGEST)!)
  directoryStore.trigger.initDirectories({
    directories: [
      { id: DIR_ID, type: 'path', fullPath: BENCH_DIR },
      { id: GRID_DIR_ID, type: 'path', fullPath: BENCH_DIR },
    ],
    activeDirectoryId: DIR_ID,
  })
  directoryStore.send({ type: 'setViewMode', mode: 'grid', directoryId: GRID_DIR_ID })
  await Promise.all([directoryHelpers.reload(DIR_ID), directoryHelpers.reload(GRID_DIR_ID)])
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

describe('file grid rendering', () => {
  for (const size of SIZES) {
    bench(
      `mount + unmount the grid (${size.toLocaleString()} rows)`,
      async () => {
        const container = document.createElement('div')
        document.body.appendChild(container)
        const root = createRoot(container)

        await act(async () => {
          root.render(
            <DirectoryContextProvider directoryId={GRID_DIR_ID}>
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
          await directoryHelpers.reload(GRID_DIR_ID)
        },
        iterations: size >= LARGEST ? 3 : 5,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})

describe('file grid windowing', () => {
  for (const size of SIZES) {
    let container: HTMLDivElement
    let root: ReturnType<typeof createRoot>
    let scroll: HTMLElement

    bench(
      `shift the visible grid window (${size.toLocaleString()} rows)`,
      async () => {
        await act(async () => {
          scroll.scrollTop += 300
          scroll.dispatchEvent(new Event('scroll'))
        })
      },
      {
        setup: async () => {
          fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
          await directoryHelpers.reload(GRID_DIR_ID)

          container = document.createElement('div')
          document.body.appendChild(container)
          root = createRoot(container)
          await act(async () => {
            root.render(
              <DirectoryContextProvider directoryId={GRID_DIR_ID}>
                <FileBrowserTable />
              </DirectoryContextProvider>
            )
          })
          scroll = container.querySelector('[data-scroll-container]') as HTMLElement
        },
        teardown: async () => {
          await act(async () => {
            root.unmount()
          })
          container.remove()
        },
        iterations: 20,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})

describe('file grid selection updates', () => {
  for (const size of SIZES) {
    let container: HTMLDivElement
    let root: ReturnType<typeof createRoot>
    let index = 0

    bench(
      `move the grid cursor (${size.toLocaleString()} rows)`,
      async () => {
        index = (index + 1) % size
        await act(async () => {
          directoryStore.send({
            type: 'setSelection',
            indexes: new Set([index]),
            last: index,
            directoryId: GRID_DIR_ID,
          })
        })
      },
      {
        setup: async () => {
          fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
          await directoryHelpers.reload(GRID_DIR_ID)

          index = 0
          container = document.createElement('div')
          document.body.appendChild(container)
          root = createRoot(container)
          await act(async () => {
            root.render(
              <DirectoryContextProvider directoryId={GRID_DIR_ID}>
                <FileBrowserTable />
              </DirectoryContextProvider>
            )
          })
        },
        teardown: async () => {
          await act(async () => {
            root.unmount()
          })
          container.remove()
        },
        iterations: 100,
        warmupTime: 0,
        warmupIterations: 3,
        time: 0,
      }
    )
  }
})

describe('file table selection updates', () => {
  for (const size of SIZES) {
    let container: HTMLDivElement
    let root: ReturnType<typeof createRoot>
    let index = 0

    bench(
      `move the list cursor (${size.toLocaleString()} rows)`,
      async () => {
        index = (index + 1) % size
        await act(async () => {
          directoryStore.send({
            type: 'setSelection',
            indexes: new Set([index]),
            last: index,
            directoryId: DIR_ID,
          })
        })
      },
      {
        setup: async () => {
          fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
          await directoryHelpers.reload(DIR_ID)

          index = 0
          container = document.createElement('div')
          document.body.appendChild(container)
          root = createRoot(container)
          await act(async () => {
            root.render(
              <DirectoryContextProvider directoryId={DIR_ID}>
                <FileBrowserTable />
              </DirectoryContextProvider>
            )
          })
        },
        teardown: async () => {
          await act(async () => {
            root.unmount()
          })
          container.remove()
        },
        iterations: 100,
        warmupTime: 0,
        warmupIterations: 3,
        time: 0,
      }
    )
  }
})

describe('file table windowing', () => {
  for (const size of SIZES) {
    let container: HTMLDivElement
    let root: ReturnType<typeof createRoot>
    let scroll: HTMLElement

    bench(
      `shift the visible window (${size.toLocaleString()} rows)`,
      async () => {
        await act(async () => {
          scroll.scrollTop += 400
          scroll.dispatchEvent(new Event('scroll'))
        })
      },
      {
        setup: async () => {
          fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
          await directoryHelpers.reload(DIR_ID)

          container = document.createElement('div')
          document.body.appendChild(container)
          root = createRoot(container)
          await act(async () => {
            root.render(
              <DirectoryContextProvider directoryId={DIR_ID}>
                <FileBrowserTable />
              </DirectoryContextProvider>
            )
          })
          scroll = container.querySelector('[data-scroll-container]') as HTMLElement
        },
        teardown: async () => {
          await act(async () => {
            root.unmount()
          })
          container.remove()
        },
        iterations: 20,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})
