import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { AuthGuard } from '@/components/auth-guard'
import { AudioPreviewProvider } from '@/components/audio-preview-bar'
import { Sidebar } from '@/components/panels/sidebar'
import { SearchInterface } from '@/components/panels/search'
import type { SearchSource } from '@/types'

const searchSchema = z.object({
  q: z.string().catch(''),
  source: z.enum(['catalog', 'youtube', 'url']).catch('catalog') as z.ZodType<SearchSource>,
  limit: z.coerce.number().int().min(1).max(50).catch(10),
})

export const Route = createFileRoute('/')({
  validateSearch: (search) => searchSchema.parse(search),
  component: Home,
})

function Home() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <AuthGuard>
      <AudioPreviewProvider>
        <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
          <Sidebar />
          <main className="safe-bottom safe-x flex min-h-0 flex-1 flex-col overflow-hidden md:pt-[env(safe-area-inset-top,0px)]">
            <SearchInterface
              search={{
                query: search.q,
                source: search.source,
                limit: search.limit,
              }}
              onSearch={({ query, source, limit }) =>
                navigate({
                  to: '/',
                  search: { q: query, source, limit },
                })
              }
            />
          </main>
        </div>
      </AudioPreviewProvider>
    </AuthGuard>
  )
}
