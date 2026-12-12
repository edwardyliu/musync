import { useState } from 'react'

import { useAuth } from '@/components/auth/auth-guard'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTrackedDownload } from '@/hooks/use-tracked-download'
import type { DownloadPrefill } from '@/lib/media'
import { buildTrackMetadata, defaultQualityFor, deriveInitialAlbumArtist } from '@/lib/metadata'
import type { DownloadQuality, LibraryScope, MediaCategory } from '@/types'

import {
  ArtworkUrlField,
  CheckboxOption,
  LibraryScopeSelect,
  QualitySelect,
  TagField,
} from './download-fields'

export type { DownloadPrefill }

interface DownloadModalProps {
  isOpen: boolean
  onClose: () => void
  sourceUrl: string
  prefill?: DownloadPrefill
}

/** Single track / podcast episode download with fully editable Navidrome ID3 tags. */
export function DownloadModal({ isOpen, onClose, sourceUrl, prefill }: DownloadModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] max-w-[520px]">
        {isOpen && (
          <DownloadModalForm
            // Fresh form state for every opened item.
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
  const startDownload = useTrackedDownload()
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
  const [quality, setQuality] = useState<DownloadQuality>(defaultQualityFor(initialCategory))
  const [autoScan, setAutoScan] = useState(true)
  const [force, setForce] = useState(false)

  const isPodcast = category === 'podcast'

  const handleCategoryChange = (nextCategory: MediaCategory) => {
    setCategory(nextCategory)
    if (nextCategory === 'podcast' && !genre.trim()) setGenre('Podcast')
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const metadata = buildTrackMetadata({
      title,
      artist,
      albumArtist,
      album,
      genre,
      releaseDate,
      trackNumber,
      artworkUrl,
      category,
    })
    onClose()
    startDownload(
      {
        source_url: sourceUrl,
        metadata,
        quality,
        force,
        library_scope: libraryScope,
        auto_scan: autoScan,
      },
      libraryScope === 'shared' ? 'Shared' : user.folder_name,
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-lg">
          {isPodcast ? 'Download Podcast Episode' : 'Download Audio'}
        </DialogTitle>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Core track / episode metadata */}
        <div className="space-y-3">
          <div className="grid gap-1.5">
            <Label htmlFor="dl-title" className="text-xs font-medium">
              {isPodcast ? 'Episode Title' : 'Title'}
            </Label>
            <Input
              id="dl-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="h-10"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="dl-artist" className="text-xs font-medium">
                {isPodcast ? 'Host / Channel' : 'Artist(s)'}
              </Label>
              <Input
                id="dl-artist"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                required
                className="h-10"
              />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="dl-album" className="text-xs font-medium">
                {isPodcast ? 'Podcast Show Name' : 'Album'}
              </Label>
              <Input
                id="dl-album"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="Leave blank if single/unknown"
                className="h-10"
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
            <TagField
              id="dl-album-artist"
              label="Album Artist"
              value={albumArtist}
              onChange={setAlbumArtist}
              placeholder="Groups multi-artist albums"
            />
            <TagField
              id="dl-genre"
              label="Genre"
              value={genre}
              onChange={setGenre}
              placeholder={isPodcast ? 'Podcast' : 'e.g. Pop, Rock'}
            />
            <TagField
              id="dl-date"
              label="Release Date / Year"
              value={releaseDate}
              onChange={setReleaseDate}
              placeholder="YYYY-MM-DD or YYYY"
            />
            <TagField
              id="dl-track-num"
              label="Track Number"
              type="number"
              inputMode="numeric"
              min="1"
              max="9999"
              value={trackNumber}
              onChange={setTrackNumber}
              placeholder="Optional"
            />
          </div>

          <ArtworkUrlField
            id="dl-artwork"
            value={artworkUrl}
            onChange={setArtworkUrl}
            placeholder="https://... (auto-filled when available)"
          />
        </div>

        {/* Download & Navidrome library options */}
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs font-medium">Media Type</Label>
            <Select
              value={category}
              onValueChange={(v) => handleCategoryChange(v as MediaCategory)}
            >
              <SelectTrigger className="h-10 w-full" aria-label="Media type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="music">Music</SelectItem>
                <SelectItem value="podcast">Podcast</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <QualitySelect value={quality} onChange={setQuality} />
        </div>

        <LibraryScopeSelect
          value={libraryScope}
          onChange={setLibraryScope}
          personalFolder={user.folder_name}
        />

        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
          <CheckboxOption checked={autoScan} onChange={setAutoScan}>
            Auto-scan Navidrome
          </CheckboxOption>
          <CheckboxOption checked={force} onChange={setForce}>
            Overwrite if exists
          </CheckboxOption>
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
