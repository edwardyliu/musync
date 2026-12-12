/**
 * iOS ignores the web manifest for launch screens; it needs one
 * `<link rel="apple-touch-startup-image">` per exact device size + orientation,
 * otherwise an installed app flashes a blank white screen on launch.
 */
import splashConfig from './apple-splash-screens.json'

export interface SplashScreen {
  /** Portrait width in CSS points (`device-width`). */
  width: number
  /** Portrait height in CSS points (`device-height`). */
  height: number
  /** `-webkit-device-pixel-ratio`. */
  ratio: number
  /** Also emit a landscape image (iPads rotate the launch screen; iPhones don't need it). */
  landscape: boolean
  devices: string
}

export type Orientation = 'portrait' | 'landscape'

export const SPLASH_SCREENS: SplashScreen[] = splashConfig.screens

/** Public path of the generated PNG, e.g. `/splash/apple-splash-1320x2868.png`. */
export function splashImagePath(screen: SplashScreen, orientation: Orientation): string {
  const portraitW = screen.width * screen.ratio
  const portraitH = screen.height * screen.ratio
  const [w, h] = orientation === 'portrait' ? [portraitW, portraitH] : [portraitH, portraitW]
  return `/splash/apple-splash-${w}x${h}.png`
}

export function splashMediaQuery(screen: SplashScreen, orientation: Orientation): string {
  return [
    'screen',
    `(device-width: ${screen.width}px)`,
    `(device-height: ${screen.height}px)`,
    `(-webkit-device-pixel-ratio: ${screen.ratio})`,
    `(orientation: ${orientation})`,
  ].join(' and ')
}

/** All startup-image `<link>` descriptors for TanStack Router's `head().links`. */
export function appleSplashLinks(screens: SplashScreen[] = SPLASH_SCREENS) {
  return screens.flatMap((screen) => {
    const orientations: Orientation[] = screen.landscape ? ['portrait', 'landscape'] : ['portrait']
    return orientations.map((orientation) => ({
      rel: 'apple-touch-startup-image',
      href: splashImagePath(screen, orientation),
      media: splashMediaQuery(screen, orientation),
    }))
  })
}
