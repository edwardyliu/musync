import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Check, Loader2, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDistanceToNow } from 'date-fns'
import type { DownloadHistoryItem } from '@/types'

interface DownloadListProps {
  downloads: DownloadHistoryItem[]
  onDownloadClick: (item: DownloadHistoryItem) => void
  onClearPending: () => void
}

export function DownloadList({ downloads, onDownloadClick, onClearPending }: DownloadListProps) {
  const hasLocalItems = downloads.some((item) => !item.id.startsWith('srv-'))

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden p-0">
      {hasLocalItems && (
        <div className="px-4 pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClearPending}
            className="h-8 w-full text-xs text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="mr-1 h-3 w-3" />
            Clear Local Alerts
          </Button>
        </div>
      )}
      <ScrollArea className="flex-1">
        <div className="space-y-3 p-4 pt-2">
          {downloads.length === 0 && (
            <p className="py-4 text-center text-sm text-muted-foreground">No downloads yet</p>
          )}
          {downloads.map((item) => (
            <div
              key={item.id}
              className="group cursor-pointer space-y-1 overflow-hidden rounded-lg border border-transparent p-3 transition-all hover:border-border hover:bg-accent/50"
              onClick={() => onDownloadClick(item)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onDownloadClick(item)
                }
              }}
              aria-label={`View download ${item.trackName}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="max-w-[190px] truncate text-sm font-medium">{item.trackName}</span>
                {item.status === 'pending' && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-500" />
                )}
                {item.status === 'success' && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-green-500" />
                )}
                {item.status === 'failure' && <X className="h-3.5 w-3.5 shrink-0 text-red-500" />}
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span className="opacity-70 transition-opacity group-hover:opacity-100">
                  {formatDistanceToNow(item.timestamp, { addSuffix: true })}
                </span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[9px] font-medium capitalize',
                    item.status === 'success' &&
                      'bg-green-500/10 text-green-600 dark:text-green-400',
                    item.status === 'failure' && 'bg-red-500/10 text-red-600 dark:text-red-400',
                    item.status === 'pending' && 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
                  )}
                >
                  {item.libraryScope === 'shared' ? 'shared' : item.status}
                </span>
              </div>
              {item.status === 'failure' && item.message && (
                <p
                  className="mt-1 max-w-full truncate text-[10px] text-red-500/80"
                  title={item.message}
                >
                  {item.message}
                </p>
              )}
            </div>
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}
