import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { RefreshCw } from 'lucide-react'

import { BrandLogo } from '@/components/app/brand-logo'
import { Button } from '@/components/ui/button'

function StatusCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="safe-top safe-bottom safe-x flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="mx-auto w-full max-w-md rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <BrandLogo className="h-7 w-7 rounded-lg shadow-xs" />
          <span className="text-sm font-semibold tracking-tight">MuSync</span>
        </div>
        <div className="text-sm text-muted-foreground">{eyebrow}</div>
        <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
        {children}
      </div>
    </div>
  )
}

export function NotFoundPage() {
  return (
    <StatusCard eyebrow="404" title="Page not found">
      <p className="mt-2 text-sm text-muted-foreground">
        The page you&apos;re looking for doesn&apos;t exist.
      </p>
      <div className="mt-6">
        <Button asChild variant="outline">
          <a href="/">Go home</a>
        </Button>
      </div>
    </StatusCard>
  )
}

/**
 * Root error boundary for render/loader errors. Production builds show a generic
 * message only — stack traces and internal error text are never rendered.
 */
export function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const isChunkLoadError =
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed/i.test(error.message)

  return (
    <StatusCard eyebrow="Something went wrong" title="MuSync hit an unexpected error">
      <p className="mt-2 text-sm text-muted-foreground">
        {isChunkLoadError
          ? 'A newer version of MuSync was deployed. Reload to get the latest version.'
          : 'Try again, or reload the app if the problem persists.'}
      </p>
      {import.meta.env.DEV && error instanceof Error ? (
        <pre className="mt-4 max-h-48 overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap">
          {error.stack ?? error.message}
        </pre>
      ) : null}
      <div className="mt-6 flex gap-2">
        {!isChunkLoadError && (
          <Button
            variant="outline"
            onClick={() => {
              reset()
              void router.invalidate()
            }}
          >
            Try again
          </Button>
        )}
        <Button onClick={() => window.location.reload()}>
          <RefreshCw />
          Reload
        </Button>
      </div>
    </StatusCard>
  )
}
