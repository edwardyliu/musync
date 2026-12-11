import * as React from 'react'
import { Pause, Play, Volume2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDuration } from '@/lib/utils'

export interface PreviewTrack {
  id: string
  title: string
  artist: string
  audioUrl: string
  artworkUrl?: string | null
}

interface AudioPreviewContextValue {
  current: PreviewTrack | null
  isPlaying: boolean
  togglePreview: (track: PreviewTrack) => void
  stopPreview: () => void
}

const AudioPreviewContext = React.createContext<AudioPreviewContextValue | null>(null)

export function useAudioPreview(): AudioPreviewContextValue {
  const ctx = React.useContext(AudioPreviewContext)
  if (!ctx) {
    throw new Error('useAudioPreview must be used inside AudioPreviewProvider')
  }
  return ctx
}

export function AudioPreviewProvider({ children }: { children: React.ReactNode }) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null)
  const [current, setCurrent] = React.useState<PreviewTrack | null>(null)
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [duration, setDuration] = React.useState(0)

  const stopPreview = React.useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    setCurrent(null)
    setIsPlaying(false)
    setProgress(0)
    setDuration(0)
  }, [])

  const togglePreview = React.useCallback(
    (track: PreviewTrack) => {
      const audio = audioRef.current
      if (!audio) return

      if (current?.id === track.id) {
        if (audio.paused) {
          void audio.play().catch(() => setIsPlaying(false))
        } else {
          audio.pause()
        }
        return
      }

      setCurrent(track)
      setProgress(0)
      setDuration(0)
      audio.src = track.audioUrl
      void audio.play().catch(() => setIsPlaying(false))
    },
    [current?.id],
  )

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value)
    if (audioRef.current && Number.isFinite(nextTime)) {
      audioRef.current.currentTime = nextTime
      setProgress(nextTime)
    }
  }

  return (
    <AudioPreviewContext.Provider value={{ current, isPlaying, togglePreview, stopPreview }}>
      {children}

      <audio
        ref={audioRef}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
      >
        <track kind="captions" />
      </audio>

      {current && (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur-md md:left-64 lg:left-72 xl:left-80">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-3 py-2.5 sm:px-4">
            {current.artworkUrl ? (
              <img
                src={current.artworkUrl}
                alt={current.title}
                className="h-10 w-10 shrink-0 rounded-md object-cover shadow-xs"
              />
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-secondary">
                <Volume2 className="h-4 w-4 text-muted-foreground" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium leading-tight">{current.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{current.artist}</p>
                </div>
                <span className="hidden shrink-0 font-mono text-[11px] text-muted-foreground sm:inline">
                  {formatDuration(progress * 1000)} / {formatDuration(duration * 1000)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={duration || 30}
                step={0.25}
                value={progress}
                onChange={handleSeek}
                aria-label="Seek audio preview"
                className="mt-1 h-1 w-full cursor-pointer accent-primary"
              />
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="h-9 w-9 rounded-full"
                onClick={() => togglePreview(current)}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-9 w-9"
                onClick={stopPreview}
                aria-label="Close preview player"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </AudioPreviewContext.Provider>
  )
}
