import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/components/auth-guard'
import { initiateDownload } from '@/lib/api'
import { extractApiError } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import { toast } from 'sonner'
import type {
  DownloadQuality,
  LibraryScope,
  MediaCategory,
  TrackMetadataInput,
} from '@/types'

export interface DownloadPrefill {
  title: string
  artist: string
  albumArtist?: string | null
  album?: string | null
  trackNumber?: number | null
  releaseDate?: string | null
  genre?: string | null
  artworkUrl?: string | null
  category?: MediaCategory
}

interface DownloadModalProps {
  isOpen: boolean
  onClose: () => void
  sourceUrl: string
  prefill?: DownloadPrefill
}

function deriveInitialAlbumArtist(prefill?: DownloadPrefill): string {
  if (prefill?.albumArtist?.trim()) return prefill.albumArtist.trim()
  const firstArtist = prefill?.artist
    ?.split(',')
    .map((s) => s.trim())
    .find(Boolean)
  return firstArtist ?? ''
}

export function DownloadModal({ isOpen, onClose, sourceUrl, prefill }: DownloadModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[95vw] max-w-[520px] overflow-y-auto">
        {isOpen && (
          <DownloadModalForm
            key={`${sourceUrl}:${prefill?.title ?? ''}:${prefill?.category ?? 'music'}`}
            onClose={onClose}
            sourceUrl={sourceUrl}
            prefill={prefill}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DownloadModalForm({
  onClose,
  sourceUrl,
  prefill,
}: {
  onClose: () => void
  sourceUrl: string
  prefill?: DownloadPrefill
}) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { addPendingDownload, updatePendingDownload, removePendingDownload } = useStore()

  const initialCategory: MediaCategory = prefill?.category ?? 'music'

  const [title, setTitle] = useState(prefill?.title ?? '')
  const [artist, setArtist] = useState(prefill?.artist ?? '')
  const [albumArtist, setAlbumArtist] = useState(deriveInitialAlbumArtist(prefill))
  const [album, setAlbum] = useState(prefill?.album ?? '')
  const [genre, setGenre] = useState(
    prefill?.genre ?? (initialCategory === 'podcast' ? 'Podcast' : ''),
  )
  const [releaseDate, setReleaseDate] = useState(prefill?.releaseDate ?? '')
  const [trackNumber, setTrackNumber] = useState(
    prefill?.trackNumber != null ? String(prefill.trackNumber) : '',
  )
  const [artworkUrl, setArtworkUrl] = useState(prefill?.artworkUrl ?? '')
  const [category, setCategory] = useState<MediaCategory>(initialCategory)
  const [libraryScope, setLibraryScope] = useState<LibraryScope>('personal')
  const [quality, setQuality] = useState<DownloadQuality>(
    initialCategory === 'podcast' ? '128' : '192',
  )
  const [autoScan, setAutoScan] = useState(true)
  const [force, setForce] = useState(false)

  const handleCategoryChange = (nextCategory: MediaCategory) => {
    setCategory(nextCategory)
    if (nextCategory === 'podcast' && !genre.trim()) {
      setGenre('Podcast')
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const cleanArtists = artist
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)

    const parsedTrackNumber = Number.parseInt(trackNumber.trim(), 10)
    const validTrackNumber =
      !Number.isNaN(parsedTrackNumber) && parsedTrackNumber >= 1 && parsedTrackNumber <= 9999
        ? parsedTrackNumber
        : null

    const metadata: TrackMetadataInput = {
      name: title.trim(),
      artists: cleanArtists.length > 0 ? cleanArtists : ['Unknown Artist'],
      album_artist: albumArtist.trim() || cleanArtists[0] || null,
      album: album.trim() || null,
      track_number: validTrackNumber,
      release_date: releaseDate.trim() || null,
      genre: genre.trim() || (category === 'podcast' ? 'Podcast' : null),
      artwork_url: artworkUrl.trim() || null,
      category,
    }

    const downloadId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    addPendingDownload({
      id: downloadId,
      timestamp: Date.now(),
      status: 'pending',
      trackName: metadata.name,
      artist: metadata.artists.join(', '),
      category,
      libraryScope,
    })

    onClose()
    toast.info(
      `Downloading "${metadata.name}" to ${libraryScope === 'shared' ? 'Shared' : user.folder_name} library...`,
    )

    initiateDownload({
      source_url: sourceUrl,
      metadata,
      quality,
      force,
      library_scope: libraryScope,
      auto_scan: autoScan,
    })
      .then((response) => {
        queryClient.invalidateQueries({ queryKey: ['downloads', 'history'] })
        if (response.success) {
          removePendingDownload(downloadId)
          toast.success(`Saved: ${response.relative_path || metadata.name}`)
        } else {
          updatePendingDownload(downloadId, {
            status: 'failure',
            message: response.message || 'Download failed',
            relativePath: response.relative_path,
          })
          toast.error(response.message || `Download failed: ${metadata.name}`)
        }
      })
      .catch((error) => {
        const message = extractApiError(error, 'Download failed')
        updatePendingDownload(downloadId, {
          status: 'failure',
          message,
        })
        toast.error(`Download failed: ${message}`)
      })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-lg">
          {category === 'podcast' ? 'Download Podcast Episode' : 'Download Audio'}
        </DialogTitle>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Core track / episode metadata */}
        <div className="space-y-3">
          <div className="grid gap-1.5">
            <Label htmlFor="dl-title" className="text-xs font-medium">
              {category === 'podcast' ? 'Episode Title' : 'Title'}
            </Label>
            <Input
              id="dl-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="h-10 text-base sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="dl-artist" className="text-xs font-medium">
                {category === 'podcast' ? 'Host / Channel' : 'Artist(s)'}
              </Label>
              <Input
                id="dl-artist"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                required
                className="h-10 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="dl-album" className="text-xs font-medium">
                {category === 'podcast' ? 'Podcast Show Name' : 'Album'}
              </Label>
              <Input
                id="dl-album"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="Leave blank if single/unknown"
                className="h-10 text-base sm:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Additional Navidrome ID3 tags (auto-populated with fallbacks, all editable) */}
        <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
          <div className="text-xs font-medium text-muted-foreground">
            Navidrome Tags (auto-filled — edit any field)
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="dl-album-artist" className="text-xs">
                Album Artist
              </Label>
              <Input
                id="dl-album-artist"
                value={albumArtist}
                onChange={(e) => setAlbumArtist(e.target.value)}
                placeholder="Groups multi-artist albums"
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="dl-genre" className="text-xs">
                Genre
              </Label>
              <Input
                id="dl-genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder={category === 'podcast' ? 'Podcast' : 'e.g. Pop, Rock'}
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="dl-date" className="text-xs">
                Release Date / Year
              </Label>
              <Input
                id="dl-date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
                placeholder="YYYY-MM-DD or YYYY"
                className="h-9 text-base sm:text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="dl-track-num" className="text-xs">
                Track Number
              </Label>
              <Input
                id="dl-track-num"
                type="number"
                min="1"
                max="9999"
                value={trackNumber}
                onChange={(e) => setTrackNumber(e.target.value)}
                placeholder="Optional"
                className="h-9 text-base sm:text-sm"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="dl-artwork" className="text-xs">
              Cover Artwork URL
            </Label>
            <div className="flex items-center gap-2">
              {artworkUrl.trim() ? (
                <img
                  src={artworkUrl.trim()}
                  alt="Cover preview"
                  className="h-9 w-9 shrink-0 rounded border object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border bg-secondary">
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
              <Input
                id="dl-artwork"
                value={artworkUrl}
                onChange={(e) => setArtworkUrl(e.target.value)}
                placeholder="https://... (auto-filled when available)"
                className="h-9 flex-1 text-base sm:text-sm"
              />
            </div>
          </div>
        </div>

        {/* Download & Navidrome library options */}
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs font-medium">Media Type</Label>
            <Select value={category} onValueChange={(v) => handleCategoryChange(v as MediaCategory)}>
              <SelectTrigger className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="music">Music</SelectItem>
                <SelectItem value="podcast">Podcast</SelectItem>
              </SelectContent>
            </Select>
          </div>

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
        </div>

        <div className="grid gap-1.5">
          <Label className="text-xs font-medium">Destination Navidrome Library</Label>
          <Select value={libraryScope} onValueChange={(v) => setLibraryScope(v as LibraryScope)}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="personal">Personal library (/{user.folder_name})</SelectItem>
              <SelectItem value="shared">Shared family library (/shared)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              checked={autoScan}
              onChange={(e) => setAutoScan(e.target.checked)}
            />
            Auto-scan Navidrome
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              checked={force}
              onChange={(e) => setForce(e.target.checked)}
            />
            Overwrite if exists
          </label>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} className="w-full sm:w-auto">
            Cancel
          </Button>
          <Button type="submit" className="w-full sm:w-auto">
            Download
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
