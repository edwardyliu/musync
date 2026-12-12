import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { DownloadCandidate } from '@/types'

import { isPodcastCandidate } from '@/lib/media'

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/

/**
 * Privacy-enhanced (no-cookie) embed. `playsinline=1` keeps iOS from forcing the video
 * into the native fullscreen player the moment it starts.
 */
export function youtubeEmbedUrl(videoId: string): string {
  const params = new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0' })
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params}`
}

interface VideoPlayerModalProps {
  video: DownloadCandidate | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function VideoPlayerModal({ video, open, onOpenChange }: VideoPlayerModalProps) {
  const isYoutubeEmbed = video && YOUTUBE_ID_RE.test(video.id) && !isPodcastCandidate(video)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[50%] w-[95vw] !max-w-[1100px] translate-y-[-50%] overflow-hidden border-none bg-black p-0">
        <DialogTitle className="sr-only">{video?.title || 'Media Preview'}</DialogTitle>
        {video && isYoutubeEmbed ? (
          <div className="aspect-video w-full">
            <iframe
              src={youtubeEmbedUrl(video.id)}
              className="h-full w-full"
              allowFullScreen
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              title={video.title}
            />
          </div>
        ) : video ? (
          <div className="flex flex-col items-center gap-4 p-6 text-white">
            <p className="text-center text-base font-medium">{video.title}</p>
            <audio controls autoPlay preload="none" src={video.url} className="w-full max-w-xl">
              <track kind="captions" />
            </audio>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
