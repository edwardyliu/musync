import { describe, expect, it } from 'vitest'

import {
  appleSplashLinks,
  SPLASH_SCREENS,
  splashImagePath,
  splashMediaQuery,
  type SplashScreen,
} from '@/pwa/apple-splash'

const IPHONE: SplashScreen = { width: 440, height: 956, ratio: 3, landscape: false, devices: 'x' }
const IPAD: SplashScreen = { width: 1024, height: 1366, ratio: 2, landscape: true, devices: 'y' }

describe('ui/src/pwa/apple-splash', () => {
  it('builds device-pixel image paths for each orientation', () => {
    expect(splashImagePath(IPHONE, 'portrait')).toBe('/splash/apple-splash-1320x2868.png')
    expect(splashImagePath(IPAD, 'landscape')).toBe('/splash/apple-splash-2732x2048.png')
  })

  it('builds exact-match media queries', () => {
    expect(splashMediaQuery(IPHONE, 'portrait')).toBe(
      'screen and (device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)',
    )
  })

  it('emits landscape links only for rotating devices', () => {
    const links = appleSplashLinks([IPHONE, IPAD])
    expect(links).toHaveLength(3)
    expect(links.every((l) => l.rel === 'apple-touch-startup-image')).toBe(true)
  })

  it('ships a unique image per configured screen', () => {
    const hrefs = appleSplashLinks(SPLASH_SCREENS).map((l) => l.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(hrefs.length).toBeGreaterThan(20)
  })
})
