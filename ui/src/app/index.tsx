import { createFileRoute } from '@tanstack/react-router'

import { AuthGuard } from '@/components/auth/auth-guard'
import { SearchInterface } from '@/components/panels/search'
import { Sidebar } from '@/components/panels/sidebar'
import { AudioPreviewProvider } from '@/components/player/audio-preview'
import { parseHomeSearch } from '@/lib/search-params'

/**
 * Main app shell: sidebar (downloads/history) + search panel.
 * The active search lives in the URL (`?q=&source=&limit=`) so results survive reloads,
 * back/forward navigation, and iOS app suspension.
 */
export const Route = createFileRoute('/')({
  validateSearch: parseHomeSearch,
  component: Home,
})

function Home() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <AuthGuard>
      <AudioPreviewProvider>
        {/* h-dvh tracks the *dynamic* viewport so the layout never hides behind Safari's
            toolbars; overflow-hidden keeps scrolling inside the panels (no body bounce). */}
        <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
          <Sidebar />
          <main className="safe-bottom safe-x flex min-h-0 flex-1 flex-col overflow-hidden md:pt-[env(safe-area-inset-top,0px)]">
            <SearchInterface
              search={{ query: search.q, source: search.source, limit: search.limit }}
              onSearch={({ query, source, limit }) =>
                navigate({ to: '/', search: { q: query, source, limit } })
              }
            />
          </main>
        </div>
      </AudioPreviewProvider>
    </AuthGuard>
  )
}
