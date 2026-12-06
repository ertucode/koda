type ThumbnailCacheEntry = {
  fullPath: string
  modifiedTimestamp: number
  data: string
  lastAccessed: number
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

/**
 * IndexedDB-backed thumbnail cache. Entries are keyed by full path and
 * invalidated by modified timestamp, so moving/renaming a file or changing it
 * regenerates the thumbnail.
 */
export function createThumbnailCache({
  databaseName,
  maxEntries,
  storeName = 'thumbnails',
}: {
  databaseName: string
  maxEntries: number
  storeName?: string
}) {
  const pendingThumbnails = new Map<string, Promise<string>>()
  // Trimming reads every cache key, so doing it on every write is too costly
  // while a large photo folder is filling the cache.
  const TRIM_INTERVAL = 25
  let writesSinceTrim = 0

  const databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)

    request.onupgradeneeded = () => {
      const database = request.result
      const store = database.createObjectStore(storeName, { keyPath: 'fullPath' })
      store.createIndex('lastAccessed', 'lastAccessed')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

  async function getEntry(fullPath: string): Promise<ThumbnailCacheEntry | undefined> {
    const database = await databasePromise
    const transaction = database.transaction(storeName, 'readonly')
    const entry = await requestResult(
      transaction.objectStore(storeName).get(fullPath) as IDBRequest<ThumbnailCacheEntry | undefined>
    )
    await transactionComplete(transaction)
    return entry
  }

  async function deleteEntry(fullPath: string): Promise<void> {
    const database = await databasePromise
    const transaction = database.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).delete(fullPath)
    await transactionComplete(transaction)
  }

  async function trimCache(): Promise<void> {
    const database = await databasePromise
    const transaction = database.transaction(storeName, 'readwrite')
    const store = transaction.objectStore(storeName)
    const entriesRequest = store.index('lastAccessed').getAll()

    entriesRequest.onsuccess = () => {
      const entries = entriesRequest.result as ThumbnailCacheEntry[]
      entries.slice(0, Math.max(0, entries.length - maxEntries)).forEach(entry => store.delete(entry.fullPath))
    }

    await transactionComplete(transaction)
  }

  async function setEntry(entry: ThumbnailCacheEntry): Promise<void> {
    const database = await databasePromise
    const transaction = database.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).put(entry)
    await transactionComplete(transaction)

    writesSinceTrim += 1
    if (writesSinceTrim >= TRIM_INTERVAL) {
      writesSinceTrim = 0
      await trimCache()
    }
  }

  return {
    async getOrGenerate(
      fullPath: string,
      modifiedTimestamp: number | null | undefined,
      generate: () => Promise<string>
    ): Promise<string> {
      if (modifiedTimestamp == null) return generate()

      const cacheKey = `${fullPath}:${modifiedTimestamp}`
      const pending = pendingThumbnails.get(cacheKey)
      if (pending) return pending

      const promise = (async () => {
        try {
          const cached = await getEntry(fullPath)
          if (cached?.modifiedTimestamp === modifiedTimestamp) {
            await setEntry({ ...cached, lastAccessed: Date.now() })
            return cached.data
          }
          if (cached) await deleteEntry(fullPath)
        } catch (error) {
          console.error('Failed to read the thumbnail cache:', error)
        }

        const data = await generate()
        try {
          await setEntry({ fullPath, modifiedTimestamp, data, lastAccessed: Date.now() })
        } catch (error) {
          console.error('Failed to persist the thumbnail cache:', error)
        }
        return data
      })()

      pendingThumbnails.set(cacheKey, promise)
      try {
        return await promise
      } finally {
        pendingThumbnails.delete(cacheKey)
      }
    },
  }
}
