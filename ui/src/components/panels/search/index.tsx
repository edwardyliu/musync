import { useQuery } from '@tanstack/react-query'

import { inspectMediaUrl, searchCatalog, searchYoutube } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { clampResultLimit } from '@/lib/search-params'
import { extractApiError } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { SearchResultData } from '@/types'

import { SearchResults } from './results'
import { SearchForm, type SearchRequest } from './search-form'

async function fetchSearchResults({
  query,
  source,
  limit,
}: SearchRequest): Promise<SearchResultData> {
  if (source === 'catalog') return { source, items: await searchCatalog(query, limit) }
  if (source === 'youtube') return { source, items: await searchYoutube(query, limit) }
  return { source, items: [await inspectMediaUrl(query)] }
}

interface SearchInterfaceProps {
  /** Active search from the URL. */
  search: SearchRequest
  /** Push a new search into the URL. */
  onSearch: (next: SearchRequest) => void
}

/** Search panel: form + results for the search currently encoded in the URL. */
export function SearchInterface({ search, onSearch }: SearchInterfaceProps) {
  const active: SearchRequest = {
    query: search.query || '',
    source: search.source || 'catalog',
    limit: clampResultLimit(search.limit),
  }
  const addSearchHistory = useStore((state) => state.addSearchHistory)

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.search(active.source, active.query, active.limit),
    queryFn: () => fetchSearchResults(active),
    enabled: Boolean(active.query),
  })

  const runSearch = (request: SearchRequest) => {
    onSearch(request)
    addSearchHistory({ ...request, timestamp: Date.now() })
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col">
      <div className="shrink-0 px-3 pt-3 sm:px-5 sm:pt-4">
        <SearchForm active={active} isSearching={isLoading} onSubmit={runSearch} />
      </div>

      <div className="min-h-0 flex-1 overflow-hidden pt-3 sm:pt-4">
        {error ? (
          <div className="p-6 text-center text-sm text-destructive" role="alert">
            {extractApiError(error, 'Error occurred while searching')}
          </div>
        ) : (
          <SearchResults
            // Remount on every new search so drill-down state (selected album, tab) resets.
            key={`${active.source}:${active.query}:${active.limit}`}
            data={data ?? null}
            isLoading={isLoading}
            onQuickSearch={(query, source) => runSearch({ query, source, limit: 10 })}
          />
        )}
      </div>
    </div>
  )
}
