// @vitest-environment node
/**
 * Backend (Electron main process) benchmarks for large folders.
 *
 * These run against real directories in the OS temp folder. They measure the
 * exact functions the renderer calls over IPC when it opens or refreshes a
 * folder, deletes an item, and refreshes again.
 *
 * Run with:
 *   npm run bench:backend
 *   KODA_BENCH_SIZES=10000 npm run bench:backend
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, bench, describe, vi, type BenchOptions } from 'vitest'
import { createDirectoryEntries, isFolderIndex, readSizes } from './fixtures'

// The trash flow (the app's default when deleting) talks to Electron's shell.
// Swap it for a real filesystem remove so the benchmark exercises the same code
// path without depending on a running Electron app.
vi.mock('electron', () => ({
  shell: {
    trashItem: async (target: string) => {
      const { rm } = await import('node:fs/promises')
      await rm(target, { recursive: true, force: true })
    },
  },
}))

import {
  getFilesAndFoldersInDirectory,
} from '../src/electron/utils/get-files-and-folders-in-directory.js'
import {
  buildItemsFromFlat,
  getFilesAndFoldersInDirectoryNative,
  isNativeListingAvailable,
  listDirectoryFlat,
} from '../src/electron/utils/get-files-and-folders-in-directory-native.js'
import { deleteFiles, deleteFilesSafe } from '../src/electron/utils/delete-files.js'
import type { Tasks } from '../src/common/Tasks.js'

const SIZES = readSizes()
const LARGEST = Math.max(...SIZES)
const NATIVE_AVAILABLE = isNativeListingAvailable()

function nativeBench(name: string, fn: () => void | Promise<void>, options?: BenchOptions) {
  if (NATIVE_AVAILABLE) bench(name, fn, options)
  else bench.skip(name, fn, options)
}

console.log(`Native listing addon: ${NATIVE_AVAILABLE ? 'available' : 'not built (run npm run build:native)'}`)

let root: string
const sizeDirectories = new Map<number, string>()

const clientMetadata: Tasks.ClientMetadata = {
  directoryId: 'benchmark',
  cursorLine: 0,
  selection: { indexes: new Set([0]), last: 0 },
}

const victimDir = () => path.join(root, `delete-${LARGEST}`)
let victimFiles: string[] = []
let victimCursor = 0

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'koda-bench-fs-'))
  for (const size of SIZES) {
    const dir = path.join(root, `list-${size}`)
    await createDirectoryEntries(dir, size)
    sizeDirectories.set(size, dir)
  }

  const entries = await createDirectoryEntries(victimDir(), LARGEST)
  victimFiles = entries.filter((_, index) => !isFolderIndex(index))
}, 120_000)

afterAll(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true })
})

describe('open folder (JS)', () => {
  for (const size of SIZES) {
    bench(
      `list ${size.toLocaleString()} entries`,
      async () => {
        await getFilesAndFoldersInDirectory(sizeDirectories.get(size)!)
      },
      {
        iterations: size >= LARGEST ? 5 : 10,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }

  bench(
    `fs.readdir only (${LARGEST.toLocaleString()} entries, baseline)`,
    async () => {
      await fs.readdir(sizeDirectories.get(LARGEST)!, { withFileTypes: true })
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )
})

describe('open folder (native, fastest path)', () => {
  for (const size of SIZES) {
    nativeBench(
      `native flat + build ${size.toLocaleString()} entries`,
      async () => {
        await getFilesAndFoldersInDirectoryNative(sizeDirectories.get(size)!)
      },
      {
        iterations: size >= LARGEST ? 5 : 10,
        warmupTime: 0,
        warmupIterations: 1,
        time: 0,
      }
    )
  }

  nativeBench(
    `native flat only (${LARGEST.toLocaleString()} entries)`,
    () => {
      const flat = listDirectoryFlat(sizeDirectories.get(LARGEST)!)
      if (!flat) throw new Error('native listing unavailable')
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )

  nativeBench(
    `native flat + explicit build (${LARGEST.toLocaleString()} entries)`,
    () => {
      const flat = listDirectoryFlat(sizeDirectories.get(LARGEST)!)
      if (!flat) throw new Error('native listing unavailable')
      buildItemsFromFlat(flat)
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )
})

const dateOptions: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
}

describe('cost breakdown (baseline, not app code)', () => {
  const dir = () => sizeDirectories.get(LARGEST)!
  const dates = Array.from({ length: LARGEST }, (_, index) => new Date(Date.UTC(2024, 0, 1) + index * 60_000))
  const sharedFormatter = new Intl.DateTimeFormat('tr-TR', dateOptions)

  bench(
    `fs.readdir + fs.stat every entry (${LARGEST.toLocaleString()})`,
    async () => {
      const currentDir = dir()
      const dirents = await fs.readdir(currentDir, { withFileTypes: true })
      await Promise.all(dirents.map(entry => fs.stat(path.join(currentDir, entry.name))))
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )

  bench(
    `toLocaleString('tr-TR') per item (${LARGEST.toLocaleString()})`,
    () => {
      for (const date of dates) date.toLocaleString('tr-TR', dateOptions)
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )

  bench(
    `shared Intl.DateTimeFormat.format per item (${LARGEST.toLocaleString()})`,
    () => {
      for (const date of dates) sharedFormatter.format(date)
    },
    { iterations: 10, warmupTime: 0, warmupIterations: 2, time: 0 }
  )
})

describe('delete one item and refresh the folder view', () => {
  // Each iteration deletes a different pre-created file, so the delete really
  // happens every time (tinybench setup runs once per task, not per iteration).
  bench(
    `permanent delete + relist (${LARGEST.toLocaleString()} entries)`,
    async () => {
      const filePath = victimFiles[victimCursor]
      if (!filePath) throw new Error('Ran out of delete candidates; increase KODA_BENCH_SIZES')
      victimCursor += 1
      await deleteFiles({ filePaths: [filePath], clientMetadata })
      await getFilesAndFoldersInDirectory(victimDir())
    },
    { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
  )

  bench(
    `trash delete + relist (${LARGEST.toLocaleString()} entries)`,
    async () => {
      const filePath = victimFiles[victimCursor]
      if (!filePath) throw new Error('Ran out of delete candidates; increase KODA_BENCH_SIZES')
      victimCursor += 1
      await deleteFilesSafe({ filePaths: [filePath], clientMetadata })
      await getFilesAndFoldersInDirectory(victimDir())
    },
    { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
  )

  nativeBench(
    `permanent delete + native relist (${LARGEST.toLocaleString()} entries)`,
    async () => {
      const filePath = victimFiles[victimCursor]
      if (!filePath) throw new Error('Ran out of delete candidates; increase KODA_BENCH_SIZES')
      victimCursor += 1
      await deleteFiles({ filePaths: [filePath], clientMetadata })
      await getFilesAndFoldersInDirectoryNative(victimDir())
    },
    { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
  )

  nativeBench(
    `trash delete + native relist (${LARGEST.toLocaleString()} entries)`,
    async () => {
      const filePath = victimFiles[victimCursor]
      if (!filePath) throw new Error('Ran out of delete candidates; increase KODA_BENCH_SIZES')
      victimCursor += 1
      await deleteFilesSafe({ filePaths: [filePath], clientMetadata })
      await getFilesAndFoldersInDirectoryNative(victimDir())
    },
    { iterations: 5, warmupTime: 0, warmupIterations: 1, time: 0 }
  )
})
