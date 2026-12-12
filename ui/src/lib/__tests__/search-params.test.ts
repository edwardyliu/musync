import { describe, expect, it } from 'vitest'

import {
  clampResultLimit,
  DEFAULT_RESULT_LIMIT,
  parseHomeSearch,
  parseInviteSearch,
  parseLoginSearch,
} from '@/lib/search-params'

describe('ui/src/lib/search-params', () => {
  it('clamps result limits into 1-50', () => {
    expect(clampResultLimit('25')).toBe(25)
    expect(clampResultLimit(0)).toBe(1)
    expect(clampResultLimit(500)).toBe(50)
    expect(clampResultLimit('abc')).toBe(DEFAULT_RESULT_LIMIT)
    expect(clampResultLimit(undefined)).toBe(DEFAULT_RESULT_LIMIT)
    expect(clampResultLimit(7.9)).toBe(7)
  })

  it('parses home search params with safe defaults', () => {
    expect(parseHomeSearch({})).toEqual({ q: '', source: 'catalog', limit: 10 })
    expect(parseHomeSearch({ q: 'muse', source: 'youtube', limit: '20' })).toEqual({
      q: 'muse',
      source: 'youtube',
      limit: 20,
    })
    expect(parseHomeSearch({ q: 42, source: 'evil', limit: -3 })).toEqual({
      q: '',
      source: 'catalog',
      limit: 1,
    })
  })

  it('parses login and invite params', () => {
    expect(parseLoginSearch({ redirect: '/?q=x' })).toEqual({ redirect: '/?q=x' })
    expect(parseLoginSearch({ redirect: ['x'] })).toEqual({ redirect: undefined })
    expect(parseInviteSearch({ token: 'abc' })).toEqual({ token: 'abc' })
    expect(parseInviteSearch({})).toEqual({ token: undefined })
  })
})
