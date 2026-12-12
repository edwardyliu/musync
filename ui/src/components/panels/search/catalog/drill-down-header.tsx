import { ArrowLeft, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'

/** Back button + title row shared by every catalog drill-down view. */
export function DrillDownHeader({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: string
  subtitle?: React.ReactNode
  onBack: () => void
  action?: React.ReactNode
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="h-10 w-10 shrink-0"
          aria-label="Back to results"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold sm:text-xl">{title}</h2>
          {subtitle ? (
            <p className="truncate text-xs text-muted-foreground sm:text-sm">{subtitle}</p>
          ) : null}
        </div>
      </div>
      {action}
    </div>
  )
}

/** Centered spinner / error used while a drill-down query resolves. */
export function QueryStatus({ isLoading, error }: { isLoading: boolean; error: string | null }) {
  if (isLoading) {
    return (
      <div className="flex justify-center p-8" role="status" aria-label="Loading">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (error) {
    return (
      <p className="p-4 text-center text-sm text-destructive" role="alert">
        {error}
      </p>
    )
  }
  return null
}
