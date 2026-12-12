import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { AxiosError, isAxiosError } from 'axios'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Format milliseconds into MM:SS or H:MM:SS without rounding seconds to 60.
 */
export function formatDuration(ms?: number | null): string {
  if (!ms || ms <= 0 || !Number.isFinite(ms)) return '0:00'
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/**
 * Prevent open redirects by allowing only relative internal application paths.
 */
export function sanitizeRedirectPath(raw?: string | null): string {
  if (!raw) return '/'
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/'
  }
  if (trimmed.startsWith('/login') || trimmed.startsWith('/invite')) {
    return '/'
  }
  return trimmed
}

export const OFFLINE_MESSAGE = 'You appear to be offline. Check your connection and try again.'

/**
 * True when a request never got an HTTP response (offline, DNS failure, proxy down,
 * CORS rejection, client timeout). Callers use this to avoid treating connectivity
 * problems as authentication failures — critical for home-screen PWAs, which are
 * often launched with flaky mobile connectivity.
 */
export function isNetworkError(error: unknown): boolean {
  return isAxiosError(error) && !error.response
}

/** True when the API rejected the request because the session is missing or expired. */
export function isUnauthorizedError(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 401
}

/**
 * Extract a human-readable error message from a FastAPI Axios error response.
 */
export function extractApiError(error: unknown, fallback = 'Request failed'): string {
  if (error instanceof AxiosError) {
    if (!error.response) {
      return error.code === AxiosError.ECONNABORTED || error.code === AxiosError.ETIMEDOUT
        ? 'The server took too long to respond. Please try again.'
        : OFFLINE_MESSAGE
    }
    const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
    if (typeof detail === 'string' && detail.trim()) {
      return detail
    }
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) =>
          typeof item === 'object' && item !== null && 'msg' in item
            ? String((item as { msg: unknown }).msg)
            : String(item),
        )
        .filter(Boolean)
      if (messages.length > 0) return messages.join(', ')
    }
    return error.message || fallback
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}

/**
 * Keyboard handler for non-button elements with role="button": activates on
 * Enter/Space like a native button (Space would otherwise scroll the list).
 */
export function onActivateKey(activate: () => void) {
  return (event: { key: string; preventDefault: () => void }) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate()
    }
  }
}

/**
 * Locally-unique id for optimistic UI entries. Deliberately avoids
 * `crypto.randomUUID()`, which is undefined outside secure contexts (plain-HTTP LAN access).
 */
export function createLocalId(prefix = 'local'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

const RELATIVE_TIME_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]
const relativeTimeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/**
 * "5 minutes ago" / "yesterday" style timestamps via the built-in Intl API
 * (replaces date-fns' formatDistanceToNow without shipping a date library).
 */
export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  const deltaSeconds = (timestamp - now) / 1000
  const absolute = Math.abs(deltaSeconds)
  if (!Number.isFinite(absolute) || absolute < 45) return 'just now'
  for (const [unit, seconds] of RELATIVE_TIME_UNITS) {
    if (absolute >= seconds) {
      return relativeTimeFormatter.format(Math.round(deltaSeconds / seconds), unit)
    }
  }
  return relativeTimeFormatter.format(Math.round(deltaSeconds / 60), 'minute')
}
