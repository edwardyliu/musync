import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'

import { OfflineBanner } from '@/components/app/offline-banner'
import { Providers } from '@/components/app/providers'
import { PwaManager } from '@/components/app/pwa-manager'
import { NotFoundPage } from '@/components/app/status-pages'
import { Toaster } from '@/components/ui/sonner'
import { appleSplashLinks } from '@/pwa/apple-splash'

import appCss from './globals.css?url'

/** Keep in sync with `background_color` in public/manifest.webmanifest and the splash PNGs. */
const DARK_BACKGROUND = '#10121a'
const LIGHT_BACKGROUND = '#f8f6f2'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      // viewport-fit=cover lets content extend under the notch / home indicator; every
      // edge-anchored element compensates with the .safe-* utilities in globals.css.
      // Never add maximum-scale/user-scalable=no: it breaks accessibility zoom, and input
      // focus-zoom is prevented by keeping form controls at >=16px instead.
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'MuSync' },
      {
        name: 'description',
        content: 'Self-hosted family music & podcast downloader for Navidrome',
      },
      { name: 'application-name', content: 'MuSync' },
      { property: 'og:site_name', content: 'MuSync' },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: 'MuSync' },
      {
        property: 'og:description',
        content: 'Self-hosted family music & podcast downloader for Navidrome',
      },
      { property: 'og:image', content: '/icon-512.png' },
      { name: 'color-scheme', content: 'dark light' },
      { name: 'theme-color', media: '(prefers-color-scheme: light)', content: LIGHT_BACKGROUND },
      { name: 'theme-color', media: '(prefers-color-scheme: dark)', content: DARK_BACKGROUND },
      // iOS "Add to Home Screen" standalone mode. `black-translucent` draws the page under
      // a transparent status bar (white text); globals.css adds a scrim in light theme.
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'MuSync' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
      // Stop iOS from turning digits (TOTP codes, track numbers) into phone links.
      { name: 'format-detection', content: 'telephone=no' },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
      { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
      { rel: 'apple-touch-icon', sizes: '167x167', href: '/apple-touch-icon-167.png' },
      { rel: 'apple-touch-icon', sizes: '152x152', href: '/apple-touch-icon-152.png' },
      ...appleSplashLinks(),
    ],
  }),
  notFoundComponent: NotFoundPage,
  component: RootComponent,
})

function RootComponent() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="overflow-x-hidden">
        <Providers>
          <div className="min-h-dvh bg-background text-foreground">
            <Outlet />
          </div>
          <OfflineBanner />
          <Toaster position="top-center" richColors />
          <PwaManager />
        </Providers>
        <Scripts />
      </body>
    </html>
  )
}
