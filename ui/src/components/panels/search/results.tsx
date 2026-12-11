import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ArrowLeft,
  Download,
  Play,
  Pause,
  Music,
  Disc,
  User,
  Podcast,
  Loader2,
  Sparkles,
} from 'lucide-react'
import { DownloadModal, type DownloadPrefill } from '@/components/modals/download-modal'
import { DownloadAlbumModal } from '@/components/modals/download-album-modal'
import { VideoPlayerModal } from '@/components/modals/video-player-modal'
import { useAudioPreview } from '@/components/audio-preview-bar'
import { VideoCard } from './video-card'
import {
  getCatalogAlbumTracks,
  getCatalogArtistTracks,
  getCatalogPodcastEpisodes,
  getCatalogTrackYoutubeCandidates,
} from '@/lib/api'
import { cn, extractApiError, formatDuration } from '@/lib/utils'
import type {
  CatalogItem,
  DownloadCandidate,
  MediaAlbum,
  MediaArtist,
  MediaPodcast,
  MediaTrack,
  SearchSource,
} from '@/types'

interface SearchResultsProps {
  data: CatalogItem[] | DownloadCandidate[] | null
  source: SearchSource
  isLoading: boolean
  onQuickSearch?: (query: string, source: SearchSource) => void
}

const QUICK_SUGGESTIONS: Array<{ label: string; query: string; source: SearchSource }> = [
  { label: 'Daft Punk', query: 'Daft Punk', source: 'catalog' },
  { label: 'Podcasts: Tech', query: 'Darknet Diaries #podcast', source: 'catalog' },
  { label: 'Lo-fi Beats (YouTube)', query: 'lofi hip hop mix', source: 'youtube' },
  { label: 'Jay Chou', query: '周杰倫', source: 'catalog' },
]

export function SearchResults({ data, source, isLoading, onQuickSearch }: SearchResultsProps) {
  const { current: previewTrack, isPlaying, togglePreview } = useAudioPreview()
  const [selectedTrack, setSelectedTrack] = useState<MediaTrack | null>(null)
  const [selectedContainer, setSelectedContainer] = useState<{
    type: 'album' | 'artist' | 'podcast'
    id: string
    name: string
    artworkUrl?: string | null
  } | null>(null)
  const [activeTab, setActiveTab] = useState('tracks')
  const [downloadState, setDownloadState] = useState<{
    open: boolean
    sourceUrl: string
    prefill?: DownloadPrefill
  }>({ open: false, sourceUrl: '' })
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false)
  const [playingVideo, setPlayingVideo] = useState<DownloadCandidate | null>(null)

  const bottomPadding = previewTrack ? 'pb-24' : 'pb-6'

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-12 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="text-xs">Searching...</span>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <div className="mb-4 rounded-2xl bg-primary/10 p-4">
          <Sparkles className="h-7 w-7 text-primary" />
        </div>
        <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
          Search, Listen &amp; Save to Navidrome
        </h2>
        <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
          Discover songs, albums, artists, and podcasts, preview audio inline, or paste any YouTube,
          SoundCloud, or podcast link to download straight to your library folder.
        </p>
        {onQuickSearch && (
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {QUICK_SUGGESTIONS.map((item) => (
              <Button
                key={item.label}
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full text-xs"
                onClick={() => onQuickSearch(item.query, item.source)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    )
  }

  // Direct YouTube search or inspected Direct URL results
  if (source === 'youtube' || source === 'url') {
    const candidates = data as DownloadCandidate[]
    if (candidates.length === 0) {
      return <div className="p-8 text-center text-sm text-muted-foreground">No results found.</div>
    }

    return (
      <ScrollArea className="h-full">
        <div className={cn('space-y-3 px-3 sm:px-5', bottomPadding)}>
          {candidates.map((candidate) => (
            <VideoCard
              key={candidate.id}
              video={candidate}
              onPlay={() => {
                if (candidate.extractor === 'podcast_rss') {
                  togglePreview({
                    id: candidate.id,
                    title: candidate.title,
                    artist: candidate.artist,
                    audioUrl: candidate.url,
                    artworkUrl: candidate.thumbnail,
                  })
                } else {
                  setPlayingVideo(candidate)
                  setVideoPlayerOpen(true)
                }
              }}
              onDownload={() => {
                setDownloadState({
                  open: true,
                  sourceUrl: candidate.url,
                  prefill: {
                    title: candidate.title,
                    artist: candidate.artist || 'Unknown Artist',
                    albumArtist: candidate.album_artist || candidate.artist || null,
                    album: candidate.album || null,
                    trackNumber: candidate.track_number ?? null,
                    releaseDate: candidate.release_date || candidate.upload_date || null,
                    genre:
                      candidate.genre ||
                      (candidate.extractor === 'podcast_rss' ? 'Podcast' : null),
                    artworkUrl: candidate.thumbnail,
                    category: candidate.extractor === 'podcast_rss' ? 'podcast' : 'music',
                  },
                })
              }}
            />
          ))}

          <DownloadModal
            isOpen={downloadState.open}
            onClose={() => setDownloadState((prev) => ({ ...prev, open: false }))}
            sourceUrl={downloadState.sourceUrl}
            prefill={downloadState.prefill}
          />

          <VideoPlayerModal
            video={playingVideo}
            open={videoPlayerOpen}
            onOpenChange={setVideoPlayerOpen}
          />
        </div>
      </ScrollArea>
    )
  }

  // Catalog drill-down views
  if (selectedTrack) {
    return (
      <CatalogTrackView
        track={selectedTrack}
        onBack={() => setSelectedTrack(null)}
        bottomPadding={bottomPadding}
      />
    )
  }

  if (selectedContainer) {
    if (selectedContainer.type === 'podcast') {
      return (
        <CatalogPodcastView
          podcastId={selectedContainer.id}
          name={selectedContainer.name}
          artworkUrl={selectedContainer.artworkUrl}
          onBack={() => setSelectedContainer(null)}
          bottomPadding={bottomPadding}
        />
      )
    }
    return (
      <CatalogContainerView
        type={selectedContainer.type}
        id={selectedContainer.id}
        name={selectedContainer.name}
        onBack={() => setSelectedContainer(null)}
        onSelectTrack={setSelectedTrack}
        bottomPadding={bottomPadding}
      />
    )
  }

  const catalogItems = data as CatalogItem[]
  const tracks = catalogItems.filter((i): i is MediaTrack => i.type === 'track')
  const albums = catalogItems.filter((i): i is MediaAlbum => i.type === 'album')
  const artists = catalogItems.filter((i): i is MediaArtist => i.type === 'artist')
  const podcasts = catalogItems.filter((i): i is MediaPodcast => i.type === 'podcast')

  return (
    <Tabs
      value={activeTab}
      onValueChange={setActiveTab}
      className="flex h-full flex-col px-3 sm:px-5"
    >
      <TabsList className="grid h-auto w-full grid-cols-4">
        <TabsTrigger value="tracks" className="py-2 text-xs sm:text-sm">
          Tracks <span className="ml-1 hidden opacity-70 sm:inline">({tracks.length})</span>
        </TabsTrigger>
        <TabsTrigger value="albums" className="py-2 text-xs sm:text-sm">
          Albums <span className="ml-1 hidden opacity-70 sm:inline">({albums.length})</span>
        </TabsTrigger>
        <TabsTrigger value="artists" className="py-2 text-xs sm:text-sm">
          Artists <span className="ml-1 hidden opacity-70 sm:inline">({artists.length})</span>
        </TabsTrigger>
        <TabsTrigger value="podcasts" className="py-2 text-xs sm:text-sm">
          Podcasts <span className="ml-1 hidden opacity-70 sm:inline">({podcasts.length})</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="tracks" className="mt-3 min-h-0 flex-1">
        <ScrollArea className="h-full">
          <div className={cn('space-y-1 pr-2 sm:pr-3', bottomPadding)}>
            {tracks.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">No tracks found.</p>
            )}
            {tracks.map((track) => {
              const isThisPlaying = previewTrack?.id === track.id && isPlaying
              return (
                <div
                  key={track.id}
                  className="group flex min-h-[56px] cursor-pointer items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-accent active:bg-accent/80"
                  onClick={() => setSelectedTrack(track)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedTrack(track)
                    }
                  }}
                  aria-label={`Open track ${track.name}`}
                >
                  {track.images?.[0] ? (
                    <img
                      src={track.images[0].url}
                      alt={track.name}
                      className="h-11 w-11 shrink-0 rounded-md object-cover shadow-xs"
                      loading="lazy"
                    />
                  ) : (
                    <Music className="h-11 w-11 shrink-0 rounded-md bg-secondary p-2.5" />
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium sm:text-base">{track.name}</p>
                    <p className="truncate text-xs text-muted-foreground sm:text-sm">
                      {track.artists?.map((a) => a.name).join(', ')}
                      {track.album?.name ? ` • ${track.album.name}` : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {track.duration_ms ? (
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {formatDuration(track.duration_ms)}
                      </span>
                    ) : null}

                    {track.preview_url && (
                      <Button
                        type="button"
                        size="icon"
                        variant={isThisPlaying ? 'default' : 'ghost'}
                        className="h-9 w-9 rounded-full"
                        title={isThisPlaying ? 'Pause preview' : 'Listen to 30s preview'}
                        aria-label={isThisPlaying ? `Pause ${track.name}` : `Preview ${track.name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          togglePreview({
                            id: track.id,
                            title: track.name,
                            artist: track.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
                            audioUrl: track.preview_url!,
                            artworkUrl: track.images?.[0]?.url || track.album?.images?.[0]?.url,
                          })
                        }}
                      >
                        {isThisPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      className="h-9 w-9 rounded-full"
                      title="Find YouTube download match"
                      aria-label={`Find download for ${track.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedTrack(track)
                      }}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent value="albums" className="mt-3 min-h-0 flex-1">
        <ScrollArea className="h-full">
          {albums.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No albums found.</p>
          ) : (
            <div
              className={cn(
                'grid grid-cols-2 items-start gap-2.5 pr-2 sm:grid-cols-3 sm:gap-4 sm:pr-3 lg:grid-cols-4 xl:grid-cols-5',
                bottomPadding,
              )}
            >
              {albums.map((album) => (
                <Card
                  key={album.id}
                  className="cursor-pointer gap-0 overflow-hidden py-0 transition-all hover:-translate-y-0.5 hover:bg-accent/60 hover:shadow-md active:bg-accent/80"
                  onClick={() =>
                    setSelectedContainer({ type: 'album', id: album.id, name: album.name })
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedContainer({ type: 'album', id: album.id, name: album.name })
                    }
                  }}
                  aria-label={`Open album ${album.name}`}
                >
                  <div className="relative aspect-square bg-secondary">
                    {album.images?.[0] ? (
                      <img
                        src={album.images[0].url}
                        alt={album.name}
                        className="absolute inset-0 h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Disc className="absolute left-1/3 top-1/3 h-1/3 w-1/3 text-muted-foreground" />
                    )}
                  </div>
                  <CardContent className="p-2.5 sm:p-3">
                    <p className="truncate text-sm font-medium">{album.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {album.artists?.map((a) => a.name).join(', ')}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </ScrollArea>
      </TabsContent>

      <TabsContent value="artists" className="mt-3 min-h-0 flex-1">
        <ScrollArea className="h-full">
          {artists.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No artists found.</p>
          ) : (
            <div
              className={cn(
                'grid grid-cols-2 gap-2.5 pr-2 sm:grid-cols-3 sm:gap-4 sm:pr-3 lg:grid-cols-4 xl:grid-cols-5',
                bottomPadding,
              )}
            >
              {artists.map((artist) => (
                <Card
                  key={artist.id}
                  className="cursor-pointer gap-0 overflow-hidden py-0 transition-all hover:-translate-y-0.5 hover:bg-accent/60 hover:shadow-md active:bg-accent/80"
                  onClick={() =>
                    setSelectedContainer({ type: 'artist', id: artist.id, name: artist.name })
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedContainer({ type: 'artist', id: artist.id, name: artist.name })
                    }
                  }}
                  aria-label={`Open artist ${artist.name}`}
                >
                  <div className="relative m-3 aspect-square overflow-hidden rounded-full bg-secondary">
                    <User className="absolute left-1/3 top-1/3 h-1/3 w-1/3 text-muted-foreground" />
                  </div>
                  <CardContent className="p-2.5 text-center sm:p-3">
                    <p className="truncate text-sm font-medium">{artist.name}</p>
                    {artist.genres?.[0] && (
                      <p className="truncate text-xs text-muted-foreground">{artist.genres[0]}</p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </ScrollArea>
      </TabsContent>

      <TabsContent value="podcasts" className="mt-3 min-h-0 flex-1">
        <ScrollArea className="h-full">
          {podcasts.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No podcasts found.</p>
          ) : (
            <div
              className={cn(
                'grid grid-cols-2 items-start gap-2.5 pr-2 sm:grid-cols-3 sm:gap-4 sm:pr-3 lg:grid-cols-4 xl:grid-cols-5',
                bottomPadding,
              )}
            >
              {podcasts.map((podcast) => (
                <Card
                  key={podcast.id}
                  className="cursor-pointer gap-0 overflow-hidden py-0 transition-all hover:-translate-y-0.5 hover:bg-accent/60 hover:shadow-md active:bg-accent/80"
                  onClick={() =>
                    setSelectedContainer({
                      type: 'podcast',
                      id: podcast.id,
                      name: podcast.name,
                      artworkUrl: podcast.images?.[0]?.url,
                    })
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedContainer({
                        type: 'podcast',
                        id: podcast.id,
                        name: podcast.name,
                        artworkUrl: podcast.images?.[0]?.url,
                      })
                    }
                  }}
                  aria-label={`Open podcast ${podcast.name}`}
                >
                  <div className="relative aspect-square bg-secondary">
                    {podcast.images?.[0] ? (
                      <img
                        src={podcast.images[0].url}
                        alt={podcast.name}
                        className="absolute inset-0 h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Podcast className="absolute left-1/3 top-1/3 h-1/3 w-1/3 text-muted-foreground" />
                    )}
                  </div>
                  <CardContent className="p-2.5 sm:p-3">
                    <p className="truncate text-sm font-medium">{podcast.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {podcast.author || 'Podcast'}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </ScrollArea>
      </TabsContent>
    </Tabs>
  )
}

function CatalogContainerView({
  type,
  id,
  name,
  onBack,
  onSelectTrack,
  bottomPadding,
}: {
  type: 'album' | 'artist'
  id: string
  name: string
  onBack: () => void
  onSelectTrack: (track: MediaTrack) => void
  bottomPadding: string
}) {
  const { current: previewTrack, isPlaying, togglePreview } = useAudioPreview()
  const [albumModalOpen, setAlbumModalOpen] = useState(false)
  const { data, isLoading, error } = useQuery({
    queryKey: ['catalog', type, id],
    queryFn: () => (type === 'album' ? getCatalogAlbumTracks(id) : getCatalogArtistTracks(id)),
  })

  const tracks: MediaTrack[] = Array.isArray(data) ? data : []

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" onClick={onBack} className="h-10 w-10 shrink-0">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h2 className="truncate text-lg font-bold sm:text-xl">{name}</h2>
        </div>

        {type === 'album' && tracks.length > 0 && (
          <Button
            type="button"
            size="sm"
            className="h-9 shrink-0 rounded-lg"
            onClick={() => setAlbumModalOpen(true)}
          >
            <Download className="h-4 w-4 sm:mr-1.5" />
            <span className="hidden sm:inline">Download Album</span>
            <span className="ml-1 sm:hidden">All ({tracks.length})</span>
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center p-8">
          <Loader2 className="animate-spin" />
        </div>
      ) : error ? (
        <p className="p-4 text-center text-sm text-destructive">
          {extractApiError(error, 'Failed to load tracks')}
        </p>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-1 pr-2 sm:pr-3', bottomPadding)}>
            {tracks.map((track, idx) => {
              const isThisPlaying = previewTrack?.id === track.id && isPlaying
              return (
                <div
                  key={track.id}
                  className="group flex min-h-[52px] cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-accent active:bg-accent/80"
                  onClick={() => onSelectTrack(track)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelectTrack(track)
                    }
                  }}
                  aria-label={`Open track ${track.name}`}
                >
                  <span className="hidden w-7 text-center text-xs text-muted-foreground sm:block">
                    {track.track_number ?? idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium sm:text-base">{track.name}</p>
                    <p className="truncate text-xs text-muted-foreground sm:text-sm">
                      {track.artists?.map((a) => a.name).join(', ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                      {formatDuration(track.duration_ms)}
                    </span>
                    {track.preview_url && (
                      <Button
                        type="button"
                        size="icon"
                        variant={isThisPlaying ? 'default' : 'ghost'}
                        className="h-9 w-9 rounded-full"
                        aria-label={isThisPlaying ? `Pause ${track.name}` : `Preview ${track.name}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          togglePreview({
                            id: track.id,
                            title: track.name,
                            artist: track.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
                            audioUrl: track.preview_url!,
                            artworkUrl: track.images?.[0]?.url || track.album?.images?.[0]?.url,
                          })
                        }}
                      >
                        {isThisPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      className="h-9 w-9 rounded-full"
                      aria-label={`Download ${track.name}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelectTrack(track)
                      }}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </ScrollArea>
      )}

      {type === 'album' && (
        <DownloadAlbumModal
          isOpen={albumModalOpen}
          onClose={() => setAlbumModalOpen(false)}
          albumName={name}
          tracks={tracks}
        />
      )}
    </div>
  )
}

function CatalogPodcastView({
  podcastId,
  name,
  artworkUrl,
  onBack,
  bottomPadding,
}: {
  podcastId: string
  name: string
  artworkUrl?: string | null
  onBack: () => void
  bottomPadding: string
}) {
  const { togglePreview } = useAudioPreview()
  const { data, isLoading, error } = useQuery({
    queryKey: ['catalog', 'podcast', podcastId, 'episodes'],
    queryFn: () => getCatalogPodcastEpisodes(podcastId),
  })

  const [downloadState, setDownloadState] = useState<{
    open: boolean
    sourceUrl: string
    prefill?: DownloadPrefill
  }>({ open: false, sourceUrl: '' })

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <div className="mb-3 flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="h-10 w-10 shrink-0">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold sm:text-xl">{name}</h2>
          <p className="text-xs text-muted-foreground">Tap any episode to listen inline or download</p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center p-8">
          <Loader2 className="animate-spin" />
        </div>
      ) : error ? (
        <p className="p-4 text-center text-sm text-destructive">
          {extractApiError(error, 'Failed to load podcast episodes')}
        </p>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-3 pr-2 sm:pr-3', bottomPadding)}>
            {data?.map((episode) => (
              <VideoCard
                key={episode.id}
                video={episode}
                onPlay={() =>
                  togglePreview({
                    id: episode.id,
                    title: episode.title,
                    artist: episode.artist || name,
                    audioUrl: episode.url,
                    artworkUrl: episode.thumbnail || artworkUrl,
                  })
                }
                onDownload={() => {
                  setDownloadState({
                    open: true,
                    sourceUrl: episode.url,
                    prefill: {
                      title: episode.title,
                      artist: episode.artist || name,
                      albumArtist: episode.artist || name,
                      album: name,
                      releaseDate: episode.release_date || episode.upload_date,
                      artworkUrl: episode.thumbnail || artworkUrl,
                      category: 'podcast',
                      genre: 'Podcast',
                    },
                  })
                }}
              />
            ))}
          </div>
        </ScrollArea>
      )}

      <DownloadModal
        isOpen={downloadState.open}
        onClose={() => setDownloadState((prev) => ({ ...prev, open: false }))}
        sourceUrl={downloadState.sourceUrl}
        prefill={downloadState.prefill}
      />
    </div>
  )
}

function CatalogTrackView({
  track,
  onBack,
  bottomPadding,
}: {
  track: MediaTrack
  onBack: () => void
  bottomPadding: string
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['catalog', 'track', track.id, 'youtube'],
    queryFn: () => getCatalogTrackYoutubeCandidates(track.id, 10),
  })

  const [downloadModalOpen, setDownloadModalOpen] = useState(false)
  const [downloadSourceUrl, setDownloadSourceUrl] = useState('')
  const [playingVideo, setPlayingVideo] = useState<DownloadCandidate | null>(null)
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false)

  const prefill: DownloadPrefill = {
    title: track.name,
    artist: track.artists?.map((a) => a.name).join(', ') || 'Unknown Artist',
    albumArtist:
      track.album?.artists?.[0]?.name || track.artists?.[0]?.name || 'Unknown Artist',
    album: track.album?.name,
    trackNumber: track.track_number,
    releaseDate: track.release_date || track.album?.release_date,
    genre: track.genre || track.album?.genre,
    artworkUrl: track.images?.[0]?.url || track.album?.images?.[0]?.url,
    category: 'music',
  }

  return (
    <div className="flex h-full flex-col px-3 sm:px-5">
      <div className="mb-3 flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={onBack} className="h-10 w-10 shrink-0">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold sm:text-xl">{track.name}</h2>
          <p className="truncate text-sm text-muted-foreground">{prefill.artist}</p>
        </div>
      </div>

      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Select a YouTube audio match to download
      </h3>

      {isLoading ? (
        <div className="flex justify-center p-8">
          <Loader2 className="animate-spin" />
        </div>
      ) : error ? (
        <p className="p-4 text-center text-sm text-destructive">
          {extractApiError(error, 'Failed to search YouTube candidates')}
        </p>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className={cn('space-y-3 pr-2 sm:pr-3', bottomPadding)}>
            {data?.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                onPlay={() => {
                  setPlayingVideo(video)
                  setVideoPlayerOpen(true)
                }}
                onDownload={() => {
                  setDownloadSourceUrl(video.url)
                  setDownloadModalOpen(true)
                }}
                showConfidence
              />
            ))}
          </div>
        </ScrollArea>
      )}

      <DownloadModal
        isOpen={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        sourceUrl={downloadSourceUrl}
        prefill={prefill}
      />

      <VideoPlayerModal
        video={playingVideo}
        open={videoPlayerOpen}
        onOpenChange={setVideoPlayerOpen}
      />
    </div>
  )
}
