import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Disc, Image as ImageIcon } from 'lucide-react'
import { toast } from 'sonner'

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/components/auth-guard'
import { downloadAlbumTracks } from '@/lib/album-downloader'
import { useStore } from '@/store/useStore'
import type { DownloadQuality, LibraryScope, MediaTrack } from '@/types'

interface DownloadAlbumModalProps {
  isOpen: boolean
  onClose: () => void
  albumName: string
  tracks: MediaTrack[]
}

export function DownloadAlbumModal({
  isOpen,
  onClose,
  albumName,
  tracks,
}: DownloadAlbumModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[95vw] max-w-[540px] overflow-y-auto">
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
  const { addPendingDownload, updatePendingDownload, removePendingDownload } = useStore()

  const firstTrack = tracks[0]
  const defaultAlbumArtist =
    firstTrack?.album?.artists?.[0]?.name || firstTrack?.artists?.[0]?.name || ''
  const defaultGenre = firstTrack?.genre || firstTrack?.album?.genre || ''
  const defaultReleaseDate = firstTrack?.release_date || firstTrack?.album?.release_date || ''
  const defaultArtwork = firstTrack?.images?.[0]?.url || firstTrack?.album?.images?.[0]?.url || ''

  const [album, setAlbum] = useState(albumName)
  const [albumArtist, setAlbumArtist] = useState(defaultAlbumArtist)
  const [genre, setGenre] = useState(defaultGenre)
  const [releaseDate, setReleaseDate] = useState(defaultReleaseDate)
  const [artworkUrl, setArtworkUrl] = useState(defaultArtwork)
  const [quality, setQuality] = useState<DownloadQuality>('192')
  const [libraryScope, setLibraryScope] = useState<LibraryScope>('personal')
  const [autoScan, setAutoScan] = useState(true)
  const [force, setForce] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(tracks.map((t) => t.id)),
  )

  const toggleTrack = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = selectedIds.size === tracks.length
  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(tracks.map((t) => t.id)))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const chosenTracks = tracks.filter((t) => selectedIds.has(t.id))
    if (chosenTracks.length === 0) return

    // Pre-register every selected track as pending in the sidebar Downloads list
    const pendingIdByTrack = new Map<string, string>()
    const now = Date.now()
    for (let i = 0; i < chosenTracks.length; i++) {
      const track = chosenTracks[i]
      const dlId = `alb-${now}-${i}-${track.id}`
      pendingIdByTrack.set(track.id, dlId)
      addPendingDownload({
        id: dlId,
        timestamp: now + i,
        status: 'pending',
        trackName: track.name,
        artist: track.artists?.map((a) => a.name).join(', ') || albumArtist,
        category: 'music',
        libraryScope,
      })
    }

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
        const dlId = pendingIdByTrack.get(track.id)
        if (dlId) removePendingDownload(dlId)
        queryClient.invalidateQueries({ queryKey: ['downloads', 'history'] })
      },
      onTrackFailure: (track, message) => {
        const dlId = pendingIdByTrack.get(track.id)
        if (dlId) {
          updatePendingDownload(dlId, { status: 'failure', message })
        }
        queryClient.invalidateQueries({ queryKey: ['downloads', 'history'] })
      },
    }).then((summary) => {
      queryClient.invalidateQueries({ queryKey: ['downloads', 'history'] })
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
            <div className="grid gap-1.5">
              <Label htmlFor="alb-name" className="text-xs">
                Album Name
              </Label>
              <Input
                id="alb-name"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                required
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="alb-artist" className="text-xs">
                Album Artist
              </Label>
              <Input
                id="alb-artist"
                value={albumArtist}
                onChange={(e) => setAlbumArtist(e.target.value)}
                required
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="alb-genre" className="text-xs">
                Genre
              </Label>
              <Input
                id="alb-genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Optional"
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="alb-date" className="text-xs">
                Release Date / Year
              </Label>
              <Input
                id="alb-date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                placeholder="YYYY-MM-DD or YYYY"
                className="h-9 text-base sm:text-sm"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="alb-art" className="text-xs">
              Cover Artwork URL
            </Label>
            <div className="flex items-center gap-2">
              {artworkUrl.trim() ? (
                <img
                  src={artworkUrl.trim()}
                  alt="Album cover"
                  className="h-9 w-9 shrink-0 rounded border object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border bg-secondary">
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
              <Input
                id="alb-art"
                value={artworkUrl}
                onChange={(e) => setArtworkUrl(e.target.value)}
                className="h-9 flex-1 text-base sm:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Track checklist */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium">
              Tracks ({selectedIds.size}/{tracks.length} selected)
            </Label>
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={toggleAll}>
              {allSelected ? 'Deselect all' : 'Select all'}
            </Button>
          </div>
          <ScrollArea className="h-36 rounded-lg border p-2">
            <div className="space-y-1">
              {tracks.map((track, idx) => (
                <label
                  key={track.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-accent/60"
                >
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded accent-primary"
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
          <div className="grid gap-1.5">
            <Label className="text-xs font-medium">Quality (kbps)</Label>
            <Select value={quality} onValueChange={(v) => setQuality(v as DownloadQuality)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="128">128 kbps</SelectItem>
                <SelectItem value="160">160 kbps</SelectItem>
                <SelectItem value="192">192 kbps</SelectItem>
                <SelectItem value="256">256 kbps</SelectItem>
                <SelectItem value="320">320 kbps</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label className="text-xs font-medium">Destination Library</Label>
            <Select value={libraryScope} onValueChange={(v) => setLibraryScope(v as LibraryScope)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="personal">Personal (/{user.folder_name})</SelectItem>
                <SelectItem value="shared">Shared (/shared)</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded accent-primary"
              checked={autoScan}
              onChange={(e) => setAutoScan(e.target.checked)}
            />
            Auto-scan Navidrome when done
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded accent-primary"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
            />
            Overwrite existing tracks
          </label>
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
