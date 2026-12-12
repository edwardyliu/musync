import { Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { SearchSource } from '@/types'

const QUICK_SUGGESTIONS: Array<{ label: string; query: string; source: SearchSource }> = [
  { label: 'Daft Punk', query: 'Daft Punk', source: 'catalog' },
  { label: 'Podcasts: Tech', query: 'Darknet Diaries #podcast', source: 'catalog' },
  { label: 'Lo-fi Beats (YouTube)', query: 'lofi hip hop mix', source: 'youtube' },
  { label: 'Jay Chou', query: '周杰倫', source: 'catalog' },
]

/** Landing state before any search: short explainer + one-tap example searches. */
export function SearchEmptyState({
  onQuickSearch,
}: {
  onQuickSearch?: (query: string, source: SearchSource) => void
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 rounded-2xl bg-primary/10 p-4">
        <Sparkles className="h-7 w-7 text-primary" />
      </div>
      <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
        Search, Listen &amp; Save to Navidrome
      </h2>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
        Discover songs, albums, artists, and podcasts, preview audio inline, or paste any YouTube,
        SoundCloud, or podcast link to download straight to your library folder.
      </p>
      {onQuickSearch && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {QUICK_SUGGESTIONS.map((item) => (
            <Button
              key={item.label}
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full text-xs"
              onClick={() => onQuickSearch(item.query, item.source)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
