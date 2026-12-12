import { useState } from 'react'
import { Disc, Podcast, User } from 'lucide-react'

import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { joinArtistNames } from '@/lib/media'
import { cn } from '@/lib/utils'
import type { CatalogItem, MediaAlbum, MediaArtist, MediaPodcast, MediaTrack } from '@/types'

import { usePlayerInsetClass } from '../use-media-dialogs'
import { ContainerTracksView } from './container-tracks-view'
import { MediaGrid, MediaTile } from './media-tile'
import { PodcastEpisodesView } from './podcast-episodes-view'
import { TrackMatchesView } from './track-matches-view'
import { TrackRow } from './track-row'

/** Which catalog entity the user drilled into from the result tabs. */
type CatalogSelection =
  | { kind: 'track'; track: MediaTrack }
  | { kind: 'album' | 'artist'; id: string; name: string }
  | { kind: 'podcast'; id: string; name: string; artworkUrl?: string | null }

type CatalogTab = 'tracks' | 'albums' | 'artists' | 'podcasts'

function groupCatalogItems(items: CatalogItem[]) {
  return {
    tracks: items.filter((i): i is MediaTrack => i.type === 'track'),
    albums: items.filter((i): i is MediaAlbum => i.type === 'album'),
    artists: items.filter((i): i is MediaArtist => i.type === 'artist'),
    podcasts: items.filter((i): i is MediaPodcast => i.type === 'podcast'),
  }
}

/**
 * Catalog (iTunes) results: tabbed lists plus in-place drill-down navigation.
 *
 * Drill-down uses a small selection stack instead of routes so the active tab and
 * scroll context survive going "back" from album → track → album.
 */
export function CatalogResults({ items }: { items: CatalogItem[] }) {
  const [activeTab, setActiveTab] = useState<CatalogTab>('tracks')
  const [stack, setStack] = useState<CatalogSelection[]>([])

  const open = (selection: CatalogSelection) => setStack((prev) => [...prev, selection])
  const back = () => setStack((prev) => prev.slice(0, -1))
  const selectTrack = (track: MediaTrack) => open({ kind: 'track', track })

  const selection = stack[stack.length - 1]
  if (selection?.kind === 'track') {
    return <TrackMatchesView track={selection.track} onBack={back} />
  }
  if (selection?.kind === 'podcast') {
    return (
      <PodcastEpisodesView
        podcastId={selection.id}
        name={selection.name}
        artworkUrl={selection.artworkUrl}
        onBack={back}
      />
    )
  }
  if (selection) {
    return (
      <ContainerTracksView
        type={selection.kind}
        id={selection.id}
        name={selection.name}
        onBack={back}
        onSelectTrack={selectTrack}
      />
    )
  }

  return (
    <CatalogTabs
      items={items}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onOpen={open}
      onSelectTrack={selectTrack}
    />
  )
}

function CatalogTabs({
  items,
  activeTab,
  onTabChange,
  onOpen,
  onSelectTrack,
}: {
  items: CatalogItem[]
  activeTab: CatalogTab
  onTabChange: (tab: CatalogTab) => void
  onOpen: (selection: CatalogSelection) => void
  onSelectTrack: (track: MediaTrack) => void
}) {
  const insetClass = usePlayerInsetClass()
  const { tracks, albums, artists, podcasts } = groupCatalogItems(items)
  const counts: Record<CatalogTab, number> = {
    tracks: tracks.length,
    albums: albums.length,
    artists: artists.length,
    podcasts: podcasts.length,
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => onTabChange(value as CatalogTab)}
      className="flex h-full flex-col px-3 sm:px-5"
    >
      <TabsList className="grid h-auto w-full grid-cols-4">
        {(Object.keys(counts) as CatalogTab[]).map((tab) => (
          <TabsTrigger key={tab} value={tab} className="py-2 text-xs capitalize sm:text-sm">
            {tab} <span className="ml-1 hidden opacity-70 sm:inline">({counts[tab]})</span>
          </TabsTrigger>
        ))}
      </TabsList>

      <ResultsTab value="tracks" isEmpty={tracks.length === 0} emptyLabel="No tracks found.">
        <div className={cn('space-y-1 pr-2 sm:pr-3', insetClass)}>
          {tracks.map((track) => (
            <TrackRow key={track.id} track={track} leading="artwork" onSelect={onSelectTrack} />
          ))}
        </div>
      </ResultsTab>

      <ResultsTab value="albums" isEmpty={albums.length === 0} emptyLabel="No albums found.">
        <MediaGrid className={insetClass}>
          {albums.map((album) => (
            <MediaTile
              key={album.id}
              title={album.name}
              subtitle={joinArtistNames(album.artists)}
              imageUrl={album.images?.[0]?.url}
              fallbackIcon={Disc}
              ariaLabel={`Open album ${album.name}`}
              onOpen={() => onOpen({ kind: 'album', id: album.id, name: album.name })}
            />
          ))}
        </MediaGrid>
      </ResultsTab>

      <ResultsTab value="artists" isEmpty={artists.length === 0} emptyLabel="No artists found.">
        <MediaGrid className={insetClass}>
          {artists.map((artist) => (
            <MediaTile
              key={artist.id}
              title={artist.name}
              subtitle={artist.genres?.[0]}
              imageUrl={artist.images?.[0]?.url}
              fallbackIcon={User}
              round
              ariaLabel={`Open artist ${artist.name}`}
              onOpen={() => onOpen({ kind: 'artist', id: artist.id, name: artist.name })}
            />
          ))}
        </MediaGrid>
      </ResultsTab>

      <ResultsTab value="podcasts" isEmpty={podcasts.length === 0} emptyLabel="No podcasts found.">
        <MediaGrid className={insetClass}>
          {podcasts.map((podcast) => (
            <MediaTile
              key={podcast.id}
              title={podcast.name}
              subtitle={podcast.author || 'Podcast'}
              imageUrl={podcast.images?.[0]?.url}
              fallbackIcon={Podcast}
              ariaLabel={`Open podcast ${podcast.name}`}
              onOpen={() =>
                onOpen({
                  kind: 'podcast',
                  id: podcast.id,
                  name: podcast.name,
                  artworkUrl: podcast.images?.[0]?.url,
                })
              }
            />
          ))}
        </MediaGrid>
      </ResultsTab>
    </Tabs>
  )
}

function ResultsTab({
  value,
  isEmpty,
  emptyLabel,
  children,
}: {
  value: CatalogTab
  isEmpty: boolean
  emptyLabel: string
  children: React.ReactNode
}) {
  return (
    <TabsContent value={value} className="mt-3 min-h-0 flex-1">
      <ScrollArea className="h-full">
        {isEmpty ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          children
        )}
      </ScrollArea>
    </TabsContent>
  )
}
