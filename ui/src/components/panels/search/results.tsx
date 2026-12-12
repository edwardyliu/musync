import { Loader2 } from 'lucide-react'

import type { SearchResultData, SearchSource } from '@/types'

import { CandidateResults } from './candidate-results'
import { CatalogResults } from './catalog/catalog-results'
import { SearchEmptyState } from './empty-state'

interface SearchResultsProps {
  data: SearchResultData | null
  isLoading: boolean
  onQuickSearch?: (query: string, source: SearchSource) => void
}

/** Picks the right result view for the active search source. */
export function SearchResults({ data, isLoading, onQuickSearch }: SearchResultsProps) {
  if (isLoading) {
    return (
      <div
        className="flex flex-col items-center justify-center gap-2 p-12 text-muted-foreground"
        role="status"
      >
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="text-xs">Searching...</span>
      </div>
    )
  }

  if (!data) return <SearchEmptyState onQuickSearch={onQuickSearch} />

  return data.source === 'catalog' ? (
    <CatalogResults items={data.items} />
  ) : (
    <CandidateResults candidates={data.items} />
  )
}
