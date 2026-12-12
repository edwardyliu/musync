import { useState } from 'react'
import { Loader2, RefreshCw, Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useLibraryScan } from '@/hooks/use-library-scan'
import { clampResultLimit, MAX_RESULT_LIMIT } from '@/lib/search-params'
import { cn } from '@/lib/utils'
import type { SearchSource } from '@/types'

export interface SearchRequest {
  query: string
  source: SearchSource
  limit: number
}

const PLACEHOLDERS: Record<SearchSource, string> = {
  catalog: 'Search songs, albums, artists, podcasts...',
  youtube: 'Search YouTube videos, live sets, podcasts...',
  url: 'Paste a YouTube, SoundCloud, or podcast URL...',
}

/**
 * Pasting a link into any source should "just work", so http(s) input is always
 * routed to Direct URL inspection.
 */
export function resolveSearchSource(query: string, source: SearchSource): SearchSource {
  return /^https?:\/\//i.test(query.trim()) ? 'url' : source
}

interface SearchFormProps {
  /** The search currently reflected in the URL; the form resets when it changes. */
  active: SearchRequest
  isSearching: boolean
  onSubmit: (request: SearchRequest) => void
}

export function SearchForm({ active, isSearching, onSubmit }: SearchFormProps) {
  const [query, setQuery] = useState(active.query)
  const [source, setSource] = useState<SearchSource>(active.source)
  const [limit, setLimit] = useState(String(active.limit))
  const { scanning, scan } = useLibraryScan()

  // Sync the editable fields when navigation (history click, back button) changes the
  // active search — derived-state pattern instead of an effect.
  const activeKey = `${active.source}:${active.query}:${active.limit}`
  const [prevActiveKey, setPrevActiveKey] = useState(activeKey)
  if (activeKey !== prevActiveKey) {
    setPrevActiveKey(activeKey)
    setQuery(active.query)
    setSource(active.source)
    setLimit(String(active.limit))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) return
    // Dismiss the iOS keyboard so results are visible immediately.
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    onSubmit({
      query: trimmed,
      source: resolveSearchSource(trimmed, source),
      limit: clampResultLimit(limit),
    })
  }

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className="flex w-full flex-col gap-2 sm:flex-row sm:items-center"
    >
      {/* Query + submit: top row on phones, middle on tablet/desktop */}
      <div className="flex flex-1 gap-2 sm:order-2">
        <Input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="Search query"
          placeholder={PLACEHOLDERS[source]}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="!h-11 flex-1 rounded-lg px-3.5 shadow-xs"
        />
        <Button
          type="submit"
          disabled={isSearching}
          aria-label={source === 'url' ? 'Inspect URL' : 'Search'}
          className="!h-11 shrink-0 rounded-lg px-4 text-sm font-medium shadow-xs sm:px-5"
        >
          {isSearching ? <Loader2 className="animate-spin" /> : <Search />}
          <span className="hidden sm:inline">{source === 'url' ? 'Inspect' : 'Search'}</span>
        </Button>
      </div>

      {/* Source selector + limit: compact row on phones, leading controls on larger screens */}
      <div className="flex items-center gap-2 sm:order-1">
        <Select value={source} onValueChange={(v) => setSource(v as SearchSource)}>
          <SelectTrigger
            aria-label="Search source"
            className="!h-10 flex-1 rounded-lg text-sm font-medium shadow-xs sm:!h-11 sm:w-[130px] sm:flex-none"
          >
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
            inputMode="numeric"
            min="1"
            max={MAX_RESULT_LIMIT}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            className="!h-10 w-[56px] rounded-lg text-center shadow-xs [appearance:textfield] sm:!h-11 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            placeholder="10"
            title={`Number of results (1-${MAX_RESULT_LIMIT})`}
            aria-label="Result limit"
          />
        )}
      </div>

      {/* Tablet/desktop scan button (phones use the top header bar) */}
      <Button
        type="button"
        variant="outline"
        onClick={() => void scan()}
        disabled={scanning}
        title="Trigger Navidrome Library Scan"
        aria-label="Trigger Navidrome library scan"
        className="hidden !h-11 !w-11 shrink-0 rounded-lg p-0 shadow-xs sm:order-3 md:inline-flex"
      >
        <RefreshCw className={cn(scanning && 'animate-spin')} />
      </Button>
    </form>
  )
}
