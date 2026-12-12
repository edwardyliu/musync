import { QueryCache, QueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query-keys'
import { isNetworkError, isUnauthorizedError } from '@/lib/utils'

/** Network blips get two quick retries; HTTP errors (4xx/5xx) surface immediately. */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return isNetworkError(error) && failureCount < 2
}

/**
 * App-wide TanStack Query client.
 *
 * - Searches hit yt-dlp/iTunes upstream, so results are treated as fresh for 5 minutes
 *   and never refetched just because the window regained focus.
 * - Any 401 from a data query means the session expired mid-use: invalidating the
 *   `/auth/me` query makes `<AuthGuard>` notice and redirect to /login.
 * - `networkMode: 'online'` (the default) pauses queries while the device is offline and
 *   resumes them automatically on reconnect instead of burning retries.
 */
export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (isUnauthorizedError(error) && query.queryKey[0] !== queryKeys.authMe[0]) {
          void client.invalidateQueries({ queryKey: queryKeys.authMe })
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
      },
    },
  })
  return client
}
