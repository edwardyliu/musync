/**
 * Single source of truth for TanStack Query cache keys.
 *
 * Invalidations must use the exact same tuple as the query that populated the cache,
 * so never inline these arrays in components — import from here instead.
 */
import type { SearchSource } from '@/types'

export const queryKeys = {
  authMe: ['auth', 'me'] as const,
  totpSetup: (challengeToken: string) => ['auth', '2fa-setup', challengeToken] as const,
  adminUsers: ['admin', 'users'] as const,
  downloadHistory: ['downloads', 'history'] as const,
  search: (source: SearchSource, query: string, limit: number) =>
    ['search', source, query, limit] as const,
  catalogContainer: (type: 'album' | 'artist', id: string) => ['catalog', type, id] as const,
  podcastEpisodes: (podcastId: string) => ['catalog', 'podcast', podcastId, 'episodes'] as const,
  trackMatches: (trackId: string) => ['catalog', 'track', trackId, 'youtube'] as const,
}
