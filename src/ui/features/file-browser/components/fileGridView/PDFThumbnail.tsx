import { useState } from 'react'
import { homeDirectory } from '@/getWindowElectron'
import { PathHelpers } from '@common/PathHelpers'
import { useWhenViewed } from '@/lib/hooks/useWhenViewed'

export function PDFThumbnail({ fullPath }: { fullPath: string }) {
  const expandedPath = PathHelpers.expandHome(homeDirectory, fullPath)
  const [visible, setVisible] = useState(false)
  const ref = useWhenViewed(() => setVisible(true))

  return (
    <div ref={ref} className="w-full h-full flex items-center justify-center overflow-hidden bg-white">
      {visible && (
        <iframe
          src={`file://${expandedPath}#page=1&view=FitH&toolbar=0&navpanes=0`}
          className="w-full h-full pointer-events-none scale-[2] origin-center"
          style={{ transform: 'scale(0.5)' }}
          loading="lazy"
          title="PDF preview"
        />
      )}
    </div>
  )
}
