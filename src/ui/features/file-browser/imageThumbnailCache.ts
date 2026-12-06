import { createThumbnailCache } from './thumbnailCache'

export const imageThumbnailCache = createThumbnailCache({
  databaseName: 'koda-image-thumbnails',
  maxEntries: 500,
})
