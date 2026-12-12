import { describe, expect, it, vi } from 'vitest'
import { AxiosError } from 'axios'
import {
  cn,
  createLocalId,
  extractApiError,
  formatDuration,
  formatRelativeTime,
  isNetworkError,
  isUnauthorizedError,
  OFFLINE_MESSAGE,
  onActivateKey,
  sanitizeRedirectPath,
} from '@/lib/utils'

function httpError(status: number, data: unknown = {}) {
  return new AxiosError(`HTTP ${status}`, String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: {} as never,
    data,
  })
}

describe('ui/src/lib/utils', () => {
  it('merges class names cleanly with cn', () => {
    const isHidden = false
    expect(cn('px-2', 'px-4', isHidden ? 'hidden' : undefined, 'text-sm')).toBe('px-4 text-sm')
  })

  it('formats durations without rounding seconds to 60', () => {
    expect(formatDuration(null)).toBe('0:00')
    expect(formatDuration(undefined)).toBe('0:00')
    expect(formatDuration(-100)).toBe('0:00')
    expect(formatDuration(59_999)).toBe('0:59')
    expect(formatDuration(185_000)).toBe('3:05')
    expect(formatDuration(3_665_000)).toBe('1:01:05')
  })

  it('prevents open redirects via sanitizeRedirectPath', () => {
    expect(sanitizeRedirectPath('')).toBe('/')
    expect(sanitizeRedirectPath(null)).toBe('/')
    expect(sanitizeRedirectPath('/?q=muse&source=catalog')).toBe('/?q=muse&source=catalog')
    expect(sanitizeRedirectPath('https://evil.example')).toBe('/')
    expect(sanitizeRedirectPath('//evil.example/path')).toBe('/')
    expect(sanitizeRedirectPath('/\\evil')).toBe('/')
    expect(sanitizeRedirectPath('/login?redirect=/')).toBe('/')
    expect(sanitizeRedirectPath('/invite?token=abc')).toBe('/')
  })

  it('extracts human-readable FastAPI and JS errors', () => {
    const stringDetailErr = new AxiosError('Bad Request', '400', undefined, undefined, {
      status: 400,
      statusText: 'Bad Request',
      headers: {},
      config: {} as never,
      data: { detail: 'Invalid TOTP code' },
    })
    expect(extractApiError(stringDetailErr)).toBe('Invalid TOTP code')

    const arrayDetailErr = new AxiosError('Unprocessable', '422', undefined, undefined, {
      status: 422,
      statusText: 'Unprocessable',
      headers: {},
      config: {} as never,
      data: { detail: [{ msg: 'Field required' }, 'extra'] },
    })
    expect(extractApiError(arrayDetailErr)).toBe('Field required, extra')

    // No HTTP response at all → connectivity problem, not a server message.
    expect(extractApiError(new AxiosError('Network Error'))).toBe(OFFLINE_MESSAGE)
    expect(extractApiError(new AxiosError('timeout', AxiosError.ECONNABORTED))).toMatch(
      /too long to respond/,
    )
    // Response without a usable detail falls back to the Axios message.
    expect(extractApiError(httpError(502, { detail: '  ' }))).toBe('HTTP 502')

    expect(extractApiError(new Error('Boom'))).toBe('Boom')
    expect(extractApiError('unknown', 'Fallback msg')).toBe('Fallback msg')
  })

  it('classifies network and auth failures', () => {
    expect(isNetworkError(new AxiosError('Network Error'))).toBe(true)
    expect(isNetworkError(httpError(500))).toBe(false)
    expect(isNetworkError(new Error('x'))).toBe(false)
    expect(isUnauthorizedError(httpError(401))).toBe(true)
    expect(isUnauthorizedError(httpError(403))).toBe(false)
    expect(isUnauthorizedError(new AxiosError('Network Error'))).toBe(false)
  })

  it('activates role=button elements on Enter/Space only', () => {
    const activate = vi.fn()
    const handler = onActivateKey(activate)
    const preventDefault = vi.fn()
    handler({ key: 'Enter', preventDefault })
    handler({ key: ' ', preventDefault })
    handler({ key: 'Tab', preventDefault })
    expect(activate).toHaveBeenCalledTimes(2)
    expect(preventDefault).toHaveBeenCalledTimes(2)
  })

  it('creates unique prefixed local ids without crypto.randomUUID', () => {
    const a = createLocalId('dl')
    const b = createLocalId('dl')
    expect(a).toMatch(/^dl-\d+-[a-z0-9]+$/)
    expect(a).not.toBe(b)
    expect(createLocalId()).toMatch(/^local-/)
  })

  it('formats relative timestamps with Intl.RelativeTimeFormat', () => {
    const now = Date.UTC(2026, 0, 10, 12)
    expect(formatRelativeTime(now - 10_000, now)).toBe('just now')
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 minutes ago')
    expect(formatRelativeTime(now - 2 * 3600_000, now)).toBe('2 hours ago')
    expect(formatRelativeTime(now - 24 * 3600_000, now)).toBe('yesterday')
    expect(formatRelativeTime(now - 400 * 24 * 3600_000, now)).toBe('last year')
    expect(formatRelativeTime(Number.NaN, now)).toBe('just now')
  })
})
