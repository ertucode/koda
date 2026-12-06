// @vitest-environment happy-dom
/**
 * Frontend (renderer) benchmarks for large folders.
 *
 * The Electron IPC bridge is mocked, so these numbers show the renderer-side
 * cost of opening a folder, deriving the visible rows, deleting an item and
 * refreshing after a delete. The backend cost is measured separately in
 * `backend.bench.ts`.
 *
 * Run with:
 *   npm run bench:frontend
 *   KODA_BENCH_SIZES=10000 npm run bench:frontend
 */
import { beforeAll, bench, describe, vi } from 'vitest'
import type { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { cloneItems, makeDirectoryItems, readSizes, withFullPaths } from './fixtures'
import { fakeElectronState } from './mock-electron'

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
import { directoryHelpers, areDirectoryContentsEqual } from '@/features/file-browser/directoryStore/directoryHelpers'
import { directoryDerivedStores } from '@/features/file-browser/directoryStore/directorySubscriptions'
import { DirectoryDataFromSettings } from '@/features/file-browser/utils/DirectoryDataFromSettings'
import type { DirectoryId } from '@/features/file-browser/directoryStore/DirectoryBase'
import type { SortState } from '@/features/file-browser/schemas'
import { confirmation } from '@/lib/components/confirmation'

const DIR_ID = 'bench' as DirectoryId
const SIZES = readSizes()
const LARGEST = Math.max(...SIZES)

const sort: SortState = { by: 'name', order: 'asc' }
const settings = {
  showDotFiles: false,
  trashForDelete: false,
  foldersOnTop: true,
  fileTypeFilter: 'all' as const,
}

const baseItems = new Map<number, GetFilesAndFoldersInDirectoryItem[]>()
for (const size of SIZES) {
  baseItems.set(size, withFullPaths(makeDirectoryItems(size), BENCH_DIR))
}

/**
 * tinybench's `setup` runs once per task, not per iteration. Rotate between a
 * few pre-built copies so every iteration processes a fresh array (like a new
 * IPC payload), without paying for the clone inside the measured function.
 */
function rotatingInputs(size: number) {
  const variants = 8
  const inputs = Array.from({ length: variants }, () => cloneItems(baseItems.get(size)!))
  let cursor = 0
  return {
    setup: () => {
      cursor = 0
    },
    next: () => {
      const input = inputs[cursor % inputs.length]
      cursor += 1
      return input
    },
  }
}

beforeAll(async () => {
  fakeElectronState.directories.set(BENCH_DIR, baseItems.get(LARGEST)!)
  directoryStore.trigger.initDirectories({
    directories: [{ id: DIR_ID, type: 'path', fullPath: BENCH_DIR }],
    activeDirectoryId: DIR_ID,
  })
  // initDirectories loads in the background; wait until the first load settles
  // so all benchmarks start from the same state.
  await directoryHelpers.reload(DIR_ID)
})

describe('derive visible rows', () => {
  for (const size of SIZES) {
    const inputs = rotatingInputs(size)

    bench(
      `filter + sort ${size.toLocaleString()} items (pure)`,
      () => {
        DirectoryDataFromSettings.getDirectoryData(inputs.next(), settings, sort)
      },
      {
        setup: inputs.setup,
        time: size >= LARGEST ? 1000 : 500,
        warmupTime: 0,
        warmupIterations: 2,
      }
    )
  }
})

describe('apply folder data to the store', () => {
  for (const size of SIZES) {
    const inputs = rotatingInputs(size)

    bench(
      `set data + derive + vim buffer (${size.toLocaleString()} items)`,
      () => {
        directoryStore.send({ type: 'setDirectoryData', data: inputs.next(), directoryId: DIR_ID })
      },
      {
        setup: inputs.setup,
        time: size >= LARGEST ? 1000 : 500,
        warmupTime: 0,
        warmupIterations: 2,
      }
    )
  }
})

describe('open folder', () => {
  for (const size of SIZES) {
    bench(
      `load folder over IPC and render data (${size.toLocaleString()} items)`,
      async () => {
        fakeElectronState.directories.set(BENCH_DIR, baseItems.get(size)!)
        await directoryHelpers.reload(DIR_ID)
      },
      {
        iterations: size >= LARGEST ? 5 : 10,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})

describe('cost breakdown (baseline, not app code)', () => {
  const largestDir = baseItems.get(LARGEST)!

  bench(
    `map ${LARGEST.toLocaleString()} items to view rows`,
    () => {
      largestDir.map(item => ({ type: 'real' as const, str: item.name, item }))
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )
})

describe('refresh the view', () => {
  bench(
    `reload after delete (${LARGEST.toLocaleString()} items)`,
    async () => {
      await directoryHelpers.reload(DIR_ID)
    },
    { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
  )

  const oldItems = baseItems.get(LARGEST)!
  const newItems = cloneItems(oldItems)
  bench(
    `contents equality check on window focus (${LARGEST.toLocaleString()} items)`,
    () => {
      areDirectoryContentsEqual(oldItems, newItems)
    },
    { iterations: 20, warmupTime: 0, warmupIterations: 3, time: 0 }
  )
})

describe('delete an item', () => {
  for (const size of SIZES) {
    const items = withFullPaths(makeDirectoryItems(size), BENCH_DIR)
    let victimIndex = 1

    bench(
      `optimistic update + delete IPC (1 of ${size.toLocaleString()})`,
      async () => {
        // Each iteration deletes a different item that is still in the store,
        // so the optimistic update has real work to do every time.
        const victim = items[victimIndex]
        if (!victim) throw new Error(`Ran out of delete candidates at ${victimIndex}`)
        victimIndex += 1

        const deleted = new Promise<void>(resolve => {
          fakeElectronState.resolveDelete = resolve
        })

        void directoryHelpers.handleDelete([victim], [], DIR_ID)
        const pending = confirmation.getSnapshot().context.confirmation
        if (!pending) throw new Error('delete confirmation did not open')

        await pending.onConfirm()
        await deleted
        confirmation.trigger.hide()
      },
      {
        setup: () => {
          victimIndex = 1
          directoryStore.send({ type: 'setDirectoryData', data: items, directoryId: DIR_ID })
        },
        iterations: size >= LARGEST ? 5 : 10,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }
})

describe('visible row count', () => {
  for (const size of SIZES) {
    bench(
      `derived rows for ${size.toLocaleString()} items`,
      () => {
        directoryStore.send({ type: 'setDirectoryData', data: cloneItems(baseItems.get(size)!), directoryId: DIR_ID })
        return directoryDerivedStores.get(DIR_ID)!.getFilteredDirectoryData()?.length
      },
      { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
    )
  }
})
