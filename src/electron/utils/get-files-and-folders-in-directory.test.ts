import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { getFileInfoByPaths, getFilesAndFoldersInDirectory } from './get-files-and-folders-in-directory.js'

const temporaryDirectories: string[] = []

async function createTemporaryDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'koda-listing-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(directory => fs.rm(directory, { recursive: true, force: true }))
  )
})

describe('modifiedAt formatting', () => {
  it('shares one formatted value per minute and changes on the next minute', async () => {
    const directory = await createTemporaryDirectory()
    const first = path.join(directory, 'first.txt')
    const second = path.join(directory, 'second.txt')
    const nextMinute = path.join(directory, 'next-minute.txt')

    await Promise.all([fs.writeFile(first, '1'), fs.writeFile(second, '2'), fs.writeFile(nextMinute, '3')])

    // Same local minute, different seconds.
    const firstTime = new Date(2024, 0, 15, 12, 0, 5)
    const secondTime = new Date(2024, 0, 15, 12, 0, 55)
    const nextMinuteTime = new Date(2024, 0, 15, 12, 1, 5)

    await fs.utimes(first, firstTime, firstTime)
    await fs.utimes(second, secondTime, secondTime)
    await fs.utimes(nextMinute, nextMinuteTime, nextMinuteTime)

    const result = await getFilesAndFoldersInDirectory(directory)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error('expected a successful listing')

    const byName = new Map(result.data.map(item => [item.name, item.modifiedAt]))
    expect(byName.get('first.txt')).toBe(byName.get('second.txt'))
    expect(byName.get('next-minute.txt')).not.toBe(byName.get('first.txt'))

    // getFileInfoByPaths uses the same formatter cache.
    const byPath = await getFileInfoByPaths([first, second, nextMinute])
    const byPathName = new Map(byPath.map(item => [item.name, item.modifiedAt]))
    expect(byPathName.get('first.txt')).toBe(byName.get('first.txt'))
    expect(byPathName.get('second.txt')).toBe(byName.get('second.txt'))
    expect(byPathName.get('next-minute.txt')).toBe(byName.get('next-minute.txt'))
  })
})
