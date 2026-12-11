import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import type { DownloadHistoryItem } from '@/types'
import { formatDistanceToNow } from 'date-fns'
import { Check, X, Loader2 } from 'lucide-react'

interface DownloadDetailsModalProps {
  item: DownloadHistoryItem | null
  onClose: () => void
}

export function DownloadDetailsModal({ item, onClose }: DownloadDetailsModalProps) {
  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-lg">Download Details</DialogTitle>
        </DialogHeader>
        {item && (
          <div className="space-y-3 py-2 text-sm">
            <div className="grid grid-cols-4 items-center gap-3">
              <span className="text-right font-medium text-muted-foreground">Title</span>
              <span className="col-span-3 truncate" title={item.trackName}>
                {item.trackName}
              </span>
            </div>

            {item.artist && (
              <div className="grid grid-cols-4 items-center gap-3">
                <span className="text-right font-medium text-muted-foreground">Artist</span>
                <span className="col-span-3 truncate">{item.artist}</span>
              </div>
            )}

            <div className="grid grid-cols-4 items-center gap-3">
              <span className="text-right font-medium text-muted-foreground">Status</span>
              <div className="col-span-3 flex items-center gap-2">
                {item.status === 'pending' && (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                )}
                {item.status === 'success' && <Check className="h-4 w-4 text-green-500" />}
                {item.status === 'failure' && <X className="h-4 w-4 text-red-500" />}
                <span className="capitalize">{item.status}</span>
              </div>
            </div>

            {item.libraryScope && (
              <div className="grid grid-cols-4 items-center gap-3">
                <span className="text-right font-medium text-muted-foreground">Library</span>
                <span className="col-span-3 capitalize">
                  {item.libraryScope} ({item.category || 'music'})
                </span>
              </div>
            )}

            {item.relativePath && (
              <div className="grid grid-cols-4 items-start gap-3">
                <span className="pt-0.5 text-right font-medium text-muted-foreground">Path</span>
                <code className="col-span-3 break-all rounded bg-muted px-2 py-1 font-mono text-xs">
                  {item.relativePath}
                </code>
              </div>
            )}

            <div className="grid grid-cols-4 items-center gap-3">
              <span className="text-right font-medium text-muted-foreground">Time</span>
              <span className="col-span-3">
                {formatDistanceToNow(item.timestamp, { addSuffix: true })}
              </span>
            </div>

            {item.message && (
              <div className="grid grid-cols-4 items-start gap-3">
                <span className="pt-1 text-right font-medium text-muted-foreground">Message</span>
                <p className="col-span-3 break-words rounded-md bg-muted p-2 text-xs text-muted-foreground">
                  {item.message}
                </p>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button onClick={onClose} className="w-full sm:w-auto">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
