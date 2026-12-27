import { ZoomImageViewer, ZoomImageTrigger, type ZoomImageFrame, type ZoomImageSelection } from './ZoomImageViewer'

export type ArticlePhotoSelection = ZoomImageSelection

export function ArticlePhotoViewer({ selection, onClose }: {
  selection: ArticlePhotoSelection
  onClose: () => void
}) {
  return <ZoomImageViewer selection={selection} onClose={onClose} />
}

export { ZoomImageViewer, ZoomImageTrigger }
export type { ZoomImageFrame, ZoomImageSelection }
