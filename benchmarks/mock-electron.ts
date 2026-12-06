/**
 * Fake `window.electron` bridge shared by the frontend benchmarks.
 *
 * It keeps folder contents in memory and mimics the IPC boundary by returning
 * fresh item objects, so benchmarks measure the renderer's real data flow.
 */
import type { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'

export type FakeElectronState = {
  directories: Map<string, GetFilesAndFoldersInDirectoryItem[]>
  getFilesCalls: number
  deleteCalls: number
  resolveDelete: (() => void) | undefined
}

export const fakeElectronState: FakeElectronState = {
  directories: new Map(),
  getFilesCalls: 0,
  deleteCalls: 0,
  resolveDelete: undefined,
}

export const fakeElectronApi = {
  getWindowArgs: () => '',
  getStartingDirectory: () => '/Users/test/bench',
  getFilesAndFoldersInDirectory: async (dir: string) => {
    fakeElectronState.getFilesCalls += 1
    const items = fakeElectronState.directories.get(dir)
    if (!items) {
      return { success: false as const, error: { type: 'message' as const, message: `missing ${dir}` } }
    }
    // Fresh objects, like the structured clone IPC performs.
    return { success: true as const, data: items.map(item => ({ ...item })) }
  },
  generateImageThumbnail: async () =>
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  deleteFiles: async () => {
    fakeElectronState.deleteCalls += 1
    fakeElectronState.resolveDelete?.()
    fakeElectronState.resolveDelete = undefined
    return { success: true as const, data: undefined }
  },
  onTaskEvent: () => () => {},
}
