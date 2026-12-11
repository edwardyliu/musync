import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Trash2 } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import type { SearchHistoryItem, SearchSource } from '@/types'

interface HistoryListProps {
  history: SearchHistoryItem[]
  onHistoryClick: (query: string, source: SearchSource, limit: number) => void
  onClearHistory: () => void
}

export function HistoryList({ history, onHistoryClick, onClearHistory }: HistoryListProps) {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden p-0">
      {history.length > 0 && (
        <div className="px-4 pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClearHistory}
            className="h-8 w-full text-xs text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="mr-1 h-3 w-3" />
            Clear History
          </Button>
        </div>
      )}
      <ScrollArea className="flex-1">
        <div className="space-y-3 p-4 pt-2">
          {history.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">No search history</p>
          )}
          {history.map((item) => (
            <div
              key={`${item.source}-${item.query}-${item.timestamp}`}
              className="group flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-transparent p-3 transition-all hover:border-border hover:bg-accent/50"
              onClick={() => onHistoryClick(item.query, item.source, item.limit)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onHistoryClick(item.query, item.source, item.limit)
                }
              }}
              aria-label={`Search ${item.source} for ${item.query}`}
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-sm font-medium">{item.query}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {item.source}
                  </span>
                  {item.source !== 'url' && (
                    <>
                      <span className="text-[10px] text-muted-foreground">•</span>
                      <span className="text-[10px] text-muted-foreground">
                        {item.limit} results
                      </span>
                    </>
                  )}
                </div>
              </div>
              <span className="shrink-0 text-[10px] text-muted-foreground opacity-70 transition-opacity group-hover:opacity-100">
                {formatDistanceToNow(item.timestamp, { addSuffix: true })}
              </span>
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}
