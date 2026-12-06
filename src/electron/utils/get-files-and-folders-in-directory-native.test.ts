import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getFilesAndFoldersInDirectory } from './get-files-and-folders-in-directory.js'
import {
  getFilesAndFoldersInDirectoryNative,
  isNativeListingAvailable,
} from './get-files-and-folders-in-directory-native.js'

const temporaryDirectories: string[] = []

async function createTemporaryDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'koda-native-listing-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(directory => fs.rm(directory, { recursive: true, force: true }))
  )
})

function normalize(items: Awaited<ReturnType<typeof getFilesAndFoldersInDirectory>>) {
  if (!items.success) throw new Error('listing failed')
  return [...items.data].sort((a, b) => a.name.localeCompare(b.name))
}

describe('getFilesAndFoldersInDirectoryNative', () => {
  it('matches the JavaScript listing', async () => {
    const directory = await createTemporaryDirectory()
    await fs.mkdir(path.join(directory, 'folder'))
    await fs.writeFile(path.join(directory, 'file.txt'), 'hello')

    const first = path.join(directory, 'first.txt')
    const second = path.join(directory, 'second.txt')
    await fs.writeFile(first, '1')
    await fs.writeFile(second, '2')
    await fs.chmod(first, 0o640)
    await fs.chmod(second, 0o755)
    const firstTime = new Date(2024, 0, 15, 12, 0, 5)
    const secondTime = new Date(2024, 0, 15, 12, 1, 55)
    await fs.utimes(first, firstTime, firstTime)
    await fs.utimes(second, secondTime, secondTime)

    const native = await getFilesAndFoldersInDirectoryNative(directory)
    const js = await getFilesAndFoldersInDirectory(directory)
    expect(normalize(native)).toEqual(normalize(js))
  })

  it('falls back for symlinks so fs.stat semantics are preserved', async () => {
    const directory = await createTemporaryDirectory()
    const target = path.join(directory, 'target.txt')
    await fs.writeFile(target, 'hello')
    await fs.symlink(target, path.join(directory, 'link.txt'))

    const native = await getFilesAndFoldersInDirectoryNative(directory)
    const js = await getFilesAndFoldersInDirectory(directory)
    expect(normalize(native)).toEqual(normalize(js))
  })

  it('reports the addon state', () => {
    // Useful context when running in CI without a native build.
    expect(typeof isNativeListingAvailable()).toBe('boolean')
  })
})
