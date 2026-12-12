/**
 * URL search-param validators for file routes (`validateSearch`).
 *
 * Search params are untrusted user input (shared links, history entries), so every
 * parser is total: unknown or malformed values fall back to safe defaults rather than
 * throwing and rendering an error page.
 */
import type { SearchSource } from '@/types'

export const SEARCH_SOURCES: readonly SearchSource[] = ['catalog', 'youtube', 'url']
export const DEFAULT_RESULT_LIMIT = 10
export const MAX_RESULT_LIMIT = 50

type RawSearch = Record<string, unknown>

const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Clamp any user-entered result count into the API's accepted 1–50 range. */
export function clampResultLimit(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseInt(asString(value), 10)
  if (!Number.isFinite(parsed)) return DEFAULT_RESULT_LIMIT
  return Math.min(MAX_RESULT_LIMIT, Math.max(1, Math.trunc(parsed)))
}

export interface HomeSearch {
  q: string
  source: SearchSource
  limit: number
}

export function parseHomeSearch(raw: RawSearch): HomeSearch {
  const source = SEARCH_SOURCES.find((s) => s === raw.source) ?? 'catalog'
  return {
    q: asString(raw.q),
    source,
    limit: raw.limit === undefined ? DEFAULT_RESULT_LIMIT : clampResultLimit(raw.limit),
  }
}

export function parseLoginSearch(raw: RawSearch): { redirect?: string } {
  return { redirect: asString(raw.redirect) || undefined }
}

export function parseInviteSearch(raw: RawSearch): { token?: string } {
  return { token: asString(raw.token) || undefined }
}
