import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Disc } from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/components/auth/auth-guard'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { downloadAlbumTracks } from '@/lib/album-downloader'
import { deriveAlbumDefaults } from '@/lib/metadata'
import { joinArtistNames } from '@/lib/media'
import { queryKeys } from '@/lib/query-keys'
import { createLocalId } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { DownloadQuality, LibraryScope, MediaTrack } from '@/types'

import {
  ArtworkUrlField,
  CheckboxOption,
  LibraryScopeSelect,
  QualitySelect,
  TagField,
} from './download-fields'

interface DownloadAlbumModalProps {
  isOpen: boolean
  onClose: () => void
  albumName: string
  tracks: MediaTrack[]
}

/** One-click album download with shared album tags and a per-track checklist. */
export function DownloadAlbumModal({
  isOpen,
  onClose,
  albumName,
  tracks,
}: DownloadAlbumModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] max-w-[540px]">
        {isOpen && (
          <DownloadAlbumForm
            key={`${albumName}:${tracks.length}`}
            albumName={albumName}
            tracks={tracks}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DownloadAlbumForm({
  albumName,
  tracks,
  onClose,
}: {
  albumName: string
  tracks: MediaTrack[]
  onClose: () => void
}) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const addPendingDownload = useStore((s) => s.addPendingDownload)
  const updatePendingDownload = useStore((s) => s.updatePendingDownload)
  const removePendingDownload = useStore((s) => s.removePendingDownload)

  const defaults = deriveAlbumDefaults(tracks)
  const [album, setAlbum] = useState(albumName)
  const [albumArtist, setAlbumArtist] = useState(defaults.albumArtist)
  const [genre, setGenre] = useState(defaults.genre)
  const [releaseDate, setReleaseDate] = useState(defaults.releaseDate)
  const [artworkUrl, setArtworkUrl] = useState(defaults.artworkUrl)
  const [quality, setQuality] = useState<DownloadQuality>('192')
  const [libraryScope, setLibraryScope] = useState<LibraryScope>('personal')
  const [autoScan, setAutoScan] = useState(true)
  const [force, setForce] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(tracks.map((t) => t.id)),
  )

  const allSelected = selectedIds.size === tracks.length

  const toggleTrack = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(tracks.map((t) => t.id)))
  }

  const refreshHistory = () =>
    void queryClient.invalidateQueries({ queryKey: queryKeys.downloadHistory })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const chosenTracks = tracks.filter((t) => selectedIds.has(t.id))
    if (chosenTracks.length === 0) return

    // Pre-register every selected track as pending in the sidebar Downloads list.
    const pendingIdByTrack = new Map<string, string>()
    const now = Date.now()
    chosenTracks.forEach((track, i) => {
      const id = createLocalId('alb')
      pendingIdByTrack.set(track.id, id)
      addPendingDownload({
        id,
        timestamp: now + i,
        status: 'pending',
        trackName: track.name,
        artist: joinArtistNames(track.artists) || albumArtist,
        category: 'music',
        libraryScope,
      })
    })

    const destLabel = libraryScope === 'shared' ? 'Shared (/shared)' : `/${user.folder_name}`
    onClose()
    toast.info(`Downloading ${chosenTracks.length} tracks from "${album}" to ${destLabel}...`)

    void downloadAlbumTracks({
      tracks: chosenTracks,
      albumName: album,
      albumArtist,
      genre,
      releaseDate,
      artworkUrl,
      quality,
      libraryScope,
      force,
      autoScan,
      onTrackSuccess: (track) => {
        const id = pendingIdByTrack.get(track.id)
        if (id) removePendingDownload(id)
        refreshHistory()
      },
      onTrackFailure: (track, message) => {
        const id = pendingIdByTrack.get(track.id)
        if (id) updatePendingDownload(id, { status: 'failure', message })
        refreshHistory()
      },
    }).then((summary) => {
      refreshHistory()
      if (summary.failed === 0) {
        toast.success(`Album complete: ${summary.succeeded}/${summary.total} tracks saved!`)
      } else {
        toast.warning(
          `Album finished: ${summary.succeeded}/${summary.total} saved, ${summary.failed} failed (check Downloads tab).`,
        )
      }
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-lg">
          <Disc className="h-5 w-5 text-primary" />
          Download Entire Album
        </DialogTitle>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
          <div className="text-xs font-medium text-muted-foreground">
            Navidrome Album Tags (auto-filled — applied to every selected track)
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TagField id="alb-name" label="Album Name" value={album} onChange={setAlbum} required />
            <TagField
              id="alb-artist"
              label="Album Artist"
              value={albumArtist}
              onChange={setAlbumArtist}
              required
            />
            <TagField
              id="alb-genre"
              label="Genre"
              value={genre}
              onChange={setGenre}
              placeholder="Optional"
            />
            <TagField
              id="alb-date"
              label="Release Date / Year"
              value={releaseDate}
              onChange={setReleaseDate}
              placeholder="YYYY-MM-DD or YYYY"
            />
          </div>

          <ArtworkUrlField id="alb-art" value={artworkUrl} onChange={setArtworkUrl} />
        </div>

        {/* Track checklist */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium">
              Tracks ({selectedIds.size}/{tracks.length} selected)
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={toggleAll}
            >
              {allSelected ? 'Deselect all' : 'Select all'}
            </Button>
          </div>
          <ScrollArea className="h-36 rounded-lg border p-2">
            <div className="space-y-1">
              {tracks.map((track, idx) => (
                <label
                  key={track.id}
                  className="flex min-h-8 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent/60"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded accent-primary"
                    checked={selectedIds.has(track.id)}
                    onChange={() => toggleTrack(track.id)}
                  />
                  <span className="w-5 text-right font-mono text-muted-foreground">
                    {track.track_number ?? idx + 1}.
                  </span>
                  <span className="truncate">{track.name}</span>
                </label>
              ))}
            </div>
          </ScrollArea>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <QualitySelect value={quality} onChange={setQuality} />
          <LibraryScopeSelect
            value={libraryScope}
            onChange={setLibraryScope}
            personalFolder={user.folder_name}
            label="Destination Library"
            compact
          />
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
          <CheckboxOption checked={autoScan} onChange={setAutoScan}>
            Auto-scan Navidrome when done
          </CheckboxOption>
          <CheckboxOption checked={force} onChange={setForce}>
            Overwrite existing tracks
          </CheckboxOption>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button type="submit" disabled={selectedIds.size === 0} className="w-full sm:w-auto">
            Download {selectedIds.size} {selectedIds.size === 1 ? 'Track' : 'Tracks'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
