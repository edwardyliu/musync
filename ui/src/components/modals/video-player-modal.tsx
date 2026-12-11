import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { DownloadCandidate } from '@/types'

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/

interface VideoPlayerModalProps {
  video: DownloadCandidate | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function VideoPlayerModal({ video, open, onOpenChange }: VideoPlayerModalProps) {
  const isYoutubeEmbed = video && YOUTUBE_ID_RE.test(video.id) && video.extractor !== 'podcast_rss'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] !max-w-[1100px] overflow-hidden border-none bg-black p-0">
        <DialogTitle className="sr-only">{video?.title || 'Media Preview'}</DialogTitle>
        {video && isYoutubeEmbed ? (
          <div className="aspect-video w-full">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1`}
              className="h-full w-full"
              allowFullScreen
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              title={video.title}
            />
          </div>
        ) : video ? (
          <div className="flex flex-col items-center gap-4 p-6 text-white">
            <p className="text-center text-base font-medium">{video.title}</p>
            <audio controls autoPlay src={video.url} className="w-full max-w-xl">
              <track kind="captions" />
            </audio>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
