import { describe, expect, it } from 'vitest'
import { AxiosError } from 'axios'
import { cn, extractApiError, formatDuration, sanitizeRedirectPath } from '@/lib/utils'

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

    const networkErr = new AxiosError('Network Error')
    expect(extractApiError(networkErr)).toBe('Network Error')

    expect(extractApiError(new Error('Boom'))).toBe('Boom')
    expect(extractApiError('unknown', 'Fallback msg')).toBe('Fallback msg')
  })
})
