import { createThumbnailCache } from './thumbnailCache'

export const videoThumbnailCache = createThumbnailCache({
  databaseName: 'koda-video-thumbnails',
  maxEntries: 100,
})
