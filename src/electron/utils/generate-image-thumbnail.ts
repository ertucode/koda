import { nativeImage } from 'electron'
import { expandHome } from './expand-home.js'

const MAX_DIMENSION = 400
const MAX_CONCURRENT = 4

let active = 0
const waiting: (() => void)[] = []

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) {
    await new Promise<void>(resolve => waiting.push(resolve))
  }
  active += 1
  try {
    return await fn()
  } finally {
    active -= 1
    waiting.shift()?.()
  }
}

/**
 * Generates a small preview for an image and returns it as a data URI.
 *
 * QuickLook (`createThumbnailFromPath`) is much cheaper than decoding a full
 * phone photo in the renderer, and it also handles formats Chromium cannot
 * display directly.
 */
export function generateImageThumbnail(filePath: string): Promise<string> {
  return withSlot(() => generateImageThumbnailNow(filePath))
}

async function generateImageThumbnailNow(filePath: string): Promise<string> {
  const expandedPath = expandHome(filePath)

  let image: Electron.NativeImage
  try {
    image = await nativeImage.createThumbnailFromPath(expandedPath, {
      width: MAX_DIMENSION,
      height: MAX_DIMENSION,
    })
  } catch {
    image = nativeImage.createFromPath(expandedPath)
  }

  if (image.isEmpty()) {
    image = nativeImage.createFromPath(expandedPath)
  }
  if (image.isEmpty()) {
    throw new Error(`Failed to generate image thumbnail for ${filePath}`)
  }

  const { width, height } = image.getSize()
  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height))
  if (scale < 1) {
    image = image.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: 'good',
    })
  }

  const jpeg = image.toJPEG(82)
  if (jpeg.length === 0) {
    return image.toDataURL()
  }
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`
}
