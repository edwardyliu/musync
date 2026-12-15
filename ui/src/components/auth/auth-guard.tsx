import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { Loader2, RefreshCw, WifiOff } from 'lucide-react'

import { BrandLogo } from '@/components/app/brand-logo'
import { Button } from '@/components/ui/button'
import { getAuthStatus, logout } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { isNetworkError } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { UserInfo } from '@/types'

interface AuthContextValue {
  user: UserInfo
  signOut: () => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

/** Current signed-in user + sign-out action. Only valid below `<AuthGuard>`. */
export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthGuard')
  }
  return ctx
}

/**
 * Gate for authenticated routes.
 *
 * Auth state lives in an HttpOnly cookie the UI cannot read, so the guard asks
 * `/auth/me` and renders one of four states:
 * - checking          → spinner (also the SSR output, since the query never runs on the server)
 * - authenticated     → children, with `useAuth()` available
 * - unauthenticated   → redirect to /login, preserving the current URL
 * - unreachable       → offline screen with retry. A network failure must NOT be treated
 *                       as "signed out", otherwise launching the installed PWA without
 *                       connectivity would bounce users to the login form.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  const { data, error, isPending, fetchStatus, refetch, isFetching } = useQuery({
    queryKey: queryKeys.authMe,
    queryFn: getAuthStatus,
    retry: false,
    staleTime: 30_000,
    // Re-validate the session whenever the app returns to the foreground
    // (iOS home-screen apps resume from suspension rather than reloading).
    refetchOnWindowFocus: true,
  })

  const unreachable = (isPending && fetchStatus === 'paused') || isNetworkError(error)
  const signedOut = !unreachable && !isPending && (Boolean(error) || !data?.user)

  // Redirect exactly once per sign-out. While the lazily-loaded /login route is pending,
  // the router already reports the *new* location to this still-mounted guard; re-running
  // the redirect on that href would nest `?redirect=/login?redirect=...` until React aborts
  // with "Maximum update depth exceeded".
  const redirectStarted = React.useRef(false)
  React.useEffect(() => {
    if (!signedOut) {
      redirectStarted.current = false
      return
    }
    if (redirectStarted.current) return
    redirectStarted.current = true
    navigate({ to: '/login', search: { redirect: location.href }, replace: true })
  }, [signedOut, navigate, location.href])

  const signOut = React.useCallback(async () => {
    try {
      await logout()
    } finally {
      queryClient.clear()
      // Search history and local download alerts live in localStorage; clear them so the
      // next family member signing in on a shared device does not see them.
      useStore.getState().resetLocalData()
      navigate({ to: '/login', search: { redirect: '' }, replace: true })
    }
  }, [queryClient, navigate])

  const user = data?.authenticated ? data.user : null
  const contextValue = React.useMemo(() => (user ? { user, signOut } : null), [user, signOut])

  if (unreachable && !user) {
    return <ServerUnreachable retrying={isFetching} onRetry={() => void refetch()} />
  }

  if (!contextValue) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background">
        <BrandLogo className="h-12 w-12 rounded-xl shadow-md" decorative={false} />
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />
      </div>
    )
  }

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
}

function ServerUnreachable({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  return (
    <div className="safe-top safe-bottom safe-x flex min-h-dvh items-center justify-center bg-background p-6">
      <div className="mx-auto flex max-w-sm flex-col items-center text-center">
        <div className="relative mb-4">
          <BrandLogo className="h-14 w-14 rounded-2xl shadow-md" />
          <div className="absolute -right-1.5 -bottom-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-muted text-muted-foreground">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </div>
        <h1 className="text-lg font-semibold">Can&apos;t reach MuSync</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          You&apos;re offline or the server is unavailable. MuSync will reconnect automatically when
          your connection returns.
        </p>
        <Button className="mt-5" onClick={onRetry} disabled={retrying}>
          <RefreshCw className={retrying ? 'animate-spin' : undefined} />
          Try again
        </Button>
      </div>
    </div>
  )
}
