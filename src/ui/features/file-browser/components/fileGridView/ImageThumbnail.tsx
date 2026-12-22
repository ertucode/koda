import { useEffect, useState } from 'react'
import { ImageIcon } from 'lucide-react'
import { GetFilesAndFoldersInDirectoryItem } from '@common/Contracts'
import { PathHelpers } from '@common/PathHelpers'
import { getWindowElectron, homeDirectory } from '@/getWindowElectron'
import { useWhenViewed } from '@/lib/hooks/useWhenViewed'
import { imageThumbnailCache } from '../../imageThumbnailCache'

export function ImageThumbnail({ item, fullPath }: { item: GetFilesAndFoldersInDirectoryItem; fullPath: string }) {
  const [data, setData] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [directFailed, setDirectFailed] = useState(false)
  const [visible, setVisible] = useState(false)

  const ref = useWhenViewed(() => setVisible(true))

  useEffect(() => {
    if (!visible) return

    // If the card is only passing through while the user scrolls, don't queue
    // thumbnail work for it. The cleanup cancels the timer when it unmounts.
    const timeout = window.setTimeout(() => {
      imageThumbnailCache
        .getOrGenerate(fullPath, item.modifiedTimestamp, () => getWindowElectron().generateImageThumbnail(fullPath))
        .then(setData)
        .catch(() => setFailed(true))
    }, 120)

    return () => window.clearTimeout(timeout)
  }, [visible, fullPath, item.modifiedTimestamp])

  const directSrc = `file://${PathHelpers.expandHome(homeDirectory, fullPath)}`

  return (
    <div ref={ref} className="w-full h-full flex items-center justify-center overflow-hidden bg-base-200">
      {data ? (
        <img src={data} alt={item.name} className="w-full h-full object-contain" decoding="async" />
      ) : failed && !directFailed ? (
        <img
          src={directSrc}
          alt={item.name}
          className="w-full h-full object-contain"
          loading="lazy"
          decoding="async"
          onError={() => setDirectFailed(true)}
        />
      ) : (
        <ImageIcon className="w-12 h-12 text-base-content/20" />
      )}
    </div>
  )
}
