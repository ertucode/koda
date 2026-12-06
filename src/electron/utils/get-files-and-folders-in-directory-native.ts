import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { getCategoryFromExtension } from '../../common/file-category.js'
import { formatFileSize } from '../../common/file-size.js'
import { GetFilesAndFoldersInDirectoryItem } from '../../common/Contracts.js'
import { GenericResult } from '../../common/GenericError.js'
import { Result } from '../../common/Result.js'
import { expandHome } from './expand-home.js'
import { formatModifiedAt, formatPermissions } from './file-listing-format.js'
import { getFilesAndFoldersInDirectory } from './get-files-and-folders-in-directory.js'

const require = createRequire(import.meta.url)

export type NativeListing = {
  names: Buffer
  offsets: Uint32Array
  types: Uint8Array
  sizes: Float64Array
  mtimes: Float64Array
  modes: Uint32Array
  count: number
  incomplete?: boolean
}

type NativeAddon = {
  listFlat: (directory: string) => NativeListing
}

let cachedAddon: NativeAddon | null | undefined

function addonCandidates() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const roots = [
    // dev: src/electron/utils or dist-electron/electron/utils -> repo root
    path.resolve(here, '../../..'),
    // dist-electron root
    path.resolve(here, '../..'),
    process.cwd(),
  ]

  const candidates: string[] = []
  for (const root of roots) {
    candidates.push(
      path.join(root, 'native', 'listdir', 'build', 'Release', 'listdir.node'),
      path.join(root, 'native', 'listdir.node'),
      path.join(root, 'dist-electron', 'native', 'listdir.node')
    )
  }

  // Packaged apps: the addon is unpacked from app.asar.
  const withUnpacked = candidates.flatMap(candidate => {
    if (!candidate.includes('app.asar')) return [candidate]
    return [candidate, candidate.replace('app.asar', 'app.asar.unpacked')]
  })
  return [...new Set(withUnpacked)]
}

function loadAddon(): NativeAddon | null {
  if (cachedAddon !== undefined) return cachedAddon
  if (process.platform !== 'darwin') {
    cachedAddon = null
    return null
  }

  for (const candidate of addonCandidates()) {
    try {
      if (!fs.existsSync(candidate)) continue
      const addon = require(candidate) as NativeAddon
      if (typeof addon.listFlat === 'function') {
        cachedAddon = addon
        return addon
      }
    } catch {
      // Try the next candidate, then fall back to the JS implementation.
    }
  }

  cachedAddon = null
  return null
}

export function isNativeListingAvailable() {
  return loadAddon() !== null
}

/** Raw native listing. Returns null when the addon is not available. */
export function listDirectoryFlat(directory: string): NativeListing | null {
  const addon = loadAddon()
  if (!addon) return null
  return addon.listFlat(expandHome(directory))
}

export function buildItemsFromFlat(flat: NativeListing): GetFilesAndFoldersInDirectoryItem[] {
  const items: GetFilesAndFoldersInDirectoryItem[] = new Array(flat.count)

  for (let i = 0; i < flat.count; i++) {
    const start = flat.offsets[i]
    const end = flat.offsets[i + 1] - 1
    const name = flat.names.toString('utf8', start, end)
    const modifiedTimestamp = flat.mtimes[i]
    const modifiedAt = formatModifiedAt(new Date(modifiedTimestamp))
    const permissions = formatPermissions(flat.modes[i])

    if (flat.types[i] === 1) {
      items[i] = {
        type: 'dir',
        name,
        ext: '',
        category: 'folder',
        size: null,
        sizeStr: '--',
        modifiedTimestamp,
        modifiedAt,
        permissions,
      }
    } else {
      const ext = path.extname(name)
      const size = flat.sizes[i]
      items[i] = {
        type: 'file',
        name,
        ext,
        category: getCategoryFromExtension(ext),
        size,
        sizeStr: size === 0 ? '--' : formatFileSize(size),
        modifiedTimestamp,
        modifiedAt,
        permissions,
      }
    }
  }

  return items
}

/**
 * Native listing with the same result shape as getFilesAndFoldersInDirectory.
 * Falls back to the JavaScript implementation when the addon is unavailable,
 * when the volume does not support getattrlistbulk, or when the native path
 * cannot preserve fs.stat semantics (for example symlinks).
 */
export async function getFilesAndFoldersInDirectoryNative(
  directory: string
): Promise<GenericResult<GetFilesAndFoldersInDirectoryItem[]>> {
  const addon = loadAddon()
  if (!addon) return getFilesAndFoldersInDirectory(directory)

  try {
    const flat = addon.listFlat(expandHome(directory))
    if (flat.incomplete) return getFilesAndFoldersInDirectory(directory)
    return Result.Success(buildItemsFromFlat(flat))
  } catch {
    return getFilesAndFoldersInDirectory(directory)
  }
}
