import type { LucideIcon } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'
import { cn, onActivateKey } from '@/lib/utils'

interface MediaTileProps {
  title: string
  subtitle?: string | null
  imageUrl?: string | null
  /** Placeholder glyph when there is no artwork. */
  fallbackIcon: LucideIcon
  /** Circular avatar treatment (artists) vs square cover art (albums, podcasts). */
  round?: boolean
  ariaLabel: string
  onOpen: () => void
}

/** Grid tile for an album, artist, or podcast in catalog results. */
export function MediaTile({
  title,
  subtitle,
  imageUrl,
  fallbackIcon: FallbackIcon,
  round = false,
  ariaLabel,
  onOpen,
}: MediaTileProps) {
  return (
    <Card
      className="cursor-pointer gap-0 overflow-hidden py-0 transition-all hover:-translate-y-0.5 hover:bg-accent/60 hover:shadow-md active:bg-accent/80"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={onActivateKey(onOpen)}
      aria-label={ariaLabel}
    >
      <div
        className={cn(
          'relative aspect-square overflow-hidden bg-secondary',
          round && 'm-3 rounded-full',
        )}
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <FallbackIcon className="absolute top-1/3 left-1/3 h-1/3 w-1/3 text-muted-foreground" />
        )}
      </div>
      <CardContent className={cn('p-2.5 sm:p-3', round && 'text-center')}>
        <p className="truncate text-sm font-medium">{title}</p>
        {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
      </CardContent>
    </Card>
  )
}

/** Responsive grid wrapper for `MediaTile`s. */
export function MediaGrid({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 items-start gap-2.5 pr-2 sm:grid-cols-3 sm:gap-4 sm:pr-3 lg:grid-cols-4 xl:grid-cols-5',
        className,
      )}
    >
      {children}
    </div>
  )
}
