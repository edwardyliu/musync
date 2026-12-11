import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Search, Loader2, RefreshCw } from 'lucide-react'
import { searchYoutube, searchCatalog, inspectMediaUrl, scanLibrary } from '@/lib/api'
import { extractApiError } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { CatalogItem, DownloadCandidate, SearchSource } from '@/types'
import { toast } from 'sonner'
import { SearchResults } from './results'

type SearchInterfaceSearch = {
  query: string
  source: SearchSource
  limit: number
}

type SearchInterfaceProps = {
  search: SearchInterfaceSearch
  onSearch: (next: SearchInterfaceSearch) => void
}

export function SearchInterface({ search, onSearch }: SearchInterfaceProps) {
  const activeQuery = search.query || ''
  const activeSource: SearchSource = search.source || 'catalog'
  const activeLimit = Math.min(50, Math.max(1, search.limit || 10))

  const [query, setQuery] = useState(activeQuery)
  const [source, setSource] = useState<SearchSource>(activeSource)
  const [limit, setLimit] = useState(String(activeLimit))
  const [prevSearchKey, setPrevSearchKey] = useState(`${activeSource}:${activeQuery}:${activeLimit}`)
  const [scanning, setScanning] = useState(false)

  const { addSearchHistory } = useStore()

  const currentSearchKey = `${activeSource}:${activeQuery}:${activeLimit}`
  if (currentSearchKey !== prevSearchKey) {
    setPrevSearchKey(currentSearchKey)
    setQuery(activeQuery)
    setSource(activeSource)
    setLimit(String(activeLimit))
  }

  const { data, isLoading, error } = useQuery<CatalogItem[] | DownloadCandidate[] | null>({
    queryKey: ['search', activeSource, activeQuery, activeLimit],
    queryFn: async () => {
      if (!activeQuery) return null
      if (activeSource === 'catalog') return searchCatalog(activeQuery, activeLimit)
      if (activeSource === 'youtube') return searchYoutube(activeQuery, activeLimit)
      const candidate = await inspectMediaUrl(activeQuery)
      return [candidate]
    },
    enabled: !!activeQuery,
  })

  const runSearch = (nextQuery: string, nextSource: SearchSource, nextLimit: number) => {
    const trimmed = nextQuery.trim()
    if (!trimmed) return

    const effectiveSource: SearchSource =
      /^https?:\/\//i.test(trimmed) && nextSource !== 'url' ? 'url' : nextSource

    onSearch({
      query: trimmed,
      source: effectiveSource,
      limit: nextLimit,
    })

    addSearchHistory({
      query: trimmed,
      source: effectiveSource,
      limit: nextLimit,
      timestamp: Date.now(),
    })
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const parsedLimit = Number.parseInt(limit, 10)
    const safeLimit = Number.isNaN(parsedLimit) ? 10 : Math.min(50, Math.max(1, parsedLimit))
    runSearch(query, source, safeLimit)
  }

  const handleScan = async () => {
    setScanning(true)
    try {
      const res = await scanLibrary()
      if (res.success) {
        toast.success(res.message || 'Navidrome scan initiated')
      } else {
        toast.warning(res.message || 'Navidrome scan not configured')
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to initiate scan'))
    } finally {
      setScanning(false)
    }
  }

  const placeholder =
    source === 'url'
      ? 'Paste a YouTube, SoundCloud, or podcast URL...'
      : source === 'youtube'
        ? 'Search YouTube videos, live sets, podcasts...'
        : 'Search songs, albums, artists, podcasts...'

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col">
      <div className="shrink-0 px-3 pt-3 sm:px-5 sm:pt-4">
        <form
          onSubmit={handleSearch}
          className="flex w-full flex-col gap-2 sm:flex-row sm:items-center"
        >
          {/* Search query + submit on mobile top row, middle on tablet/desktop */}
          <div className="flex flex-1 gap-2 sm:order-2">
            <Input
              placeholder={placeholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="!h-11 flex-1 rounded-lg px-3.5 text-base shadow-xs sm:!h-11"
            />
            <Button
              type="submit"
              disabled={isLoading}
              className="!h-11 shrink-0 rounded-lg px-4 text-sm font-medium shadow-xs sm:px-5"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin sm:mr-2" />
              ) : (
                <Search className="h-4 w-4 sm:mr-2" />
              )}
              <span className="hidden sm:inline">{source === 'url' ? 'Inspect' : 'Search'}</span>
            </Button>
          </div>

          {/* Source selector + limit: compact row on mobile, leading controls on tablet/desktop */}
          <div className="flex items-center gap-2 sm:order-1">
            <Select value={source} onValueChange={(v) => setSource(v as SearchSource)}>
              <SelectTrigger className="!h-10 flex-1 rounded-lg text-sm font-medium shadow-xs sm:!h-11 sm:w-[130px] sm:flex-none">
                <SelectValue placeholder="Source" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="catalog">Catalog</SelectItem>
                <SelectItem value="youtube">YouTube</SelectItem>
                <SelectItem value="url">Direct URL</SelectItem>
              </SelectContent>
            </Select>

            {source !== 'url' && (
              <Input
                type="number"
                min="1"
                max="50"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                className="!h-10 w-[56px] rounded-lg text-center text-base shadow-xs [appearance:textfield] sm:!h-11 sm:text-sm [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                placeholder="10"
                title="Number of results (1-50)"
                aria-label="Result limit"
              />
            )}
          </div>

          {/* Desktop/iPad Navidrome Scan button (mobile uses top header bar) */}
          <Button
            type="button"
            variant="outline"
            onClick={handleScan}
            disabled={scanning}
            title="Trigger Navidrome Library Scan"
            className="hidden !h-11 !w-11 shrink-0 rounded-lg p-0 shadow-xs sm:order-3 md:inline-flex"
          >
            <RefreshCw className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
          </Button>
        </form>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden pt-3 sm:pt-4">
        {error ? (
          <div className="p-6 text-center text-sm text-destructive">
            {extractApiError(error, 'Error occurred while searching')}
          </div>
        ) : (
          <SearchResults
            key={`${activeSource}:${activeQuery}:${activeLimit}`}
            data={data ?? null}
            source={activeSource}
            isLoading={isLoading}
            onQuickSearch={(q, s) => runSearch(q, s, 10)}
          />
        )}
      </div>
    </div>
  )
}
