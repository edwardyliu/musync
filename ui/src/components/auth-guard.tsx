import * as React from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useLocation } from '@tanstack/react-router'
import { Loader2, Copy, Check, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { beginTotpSetup, confirmTotpSetup, getAuthStatus, logout } from '@/lib/api'
import { extractApiError } from '@/lib/utils'
import type { UserInfo } from '@/types'

interface AuthContextValue {
  user: UserInfo
  signOut: () => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthGuard')
  }
  return ctx
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  const { data, isLoading, isError } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: getAuthStatus,
    retry: false,
    staleTime: 30_000,
  })

  React.useEffect(() => {
    if (!isLoading && (isError || !data?.authenticated || !data.user)) {
      navigate({
        to: '/login',
        search: { redirect: location.href },
        replace: true,
      })
    }
  }, [isLoading, isError, data, navigate, location.href])

  const signOut = React.useCallback(async () => {
    try {
      await logout()
    } finally {
      queryClient.clear()
      navigate({ to: '/login', search: { redirect: '' }, replace: true })
    }
  }, [queryClient, navigate])

  if (isLoading || !data?.authenticated || !data.user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <AuthContext.Provider value={{ user: data.user, signOut }}>{children}</AuthContext.Provider>
  )
}

interface TotpEnrollmentPanelProps {
  challengeToken: string
  onCompleted: () => void
  onCancel?: () => void
}

/**
 * Shared mandatory TOTP 2FA QR enrollment & backup recovery codes UI.
 * Used during first-time login and family invite onboarding.
 */
export function TotpEnrollmentPanel({
  challengeToken,
  onCompleted,
  onCancel,
}: TotpEnrollmentPanelProps) {
  const [code, setCode] = React.useState('')
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [copiedSecret, setCopiedSecret] = React.useState(false)
  const [copiedCodes, setCopiedCodes] = React.useState(false)
  const [submitError, setSubmitError] = React.useState<string | null>(null)

  const {
    data: setup,
    isLoading: loading,
    error: loadError,
  } = useQuery({
    queryKey: ['auth', '2fa-setup', challengeToken],
    queryFn: () => beginTotpSetup(challengeToken),
    retry: false,
    staleTime: Infinity,
  })

  const error = submitError ?? (loadError ? extractApiError(loadError, 'Failed to initialize 2FA setup') : null)

  const copyText = async (value: string, onCopied: (flag: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value)
      onCopied(true)
      toast.success('Copied to clipboard')
      setTimeout(() => onCopied(false), 2000)
    } catch {
      toast.error('Unable to copy automatically; please copy manually')
    }
  }

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError(null)
    setSubmitting(true)
    try {
      const result = await confirmTotpSetup(challengeToken, code)
      setRecoveryCodes(result.recovery_codes)
      toast.success('Two-factor authentication enabled!')
    } catch (err) {
      setSubmitError(extractApiError(err, 'Invalid authenticator code'))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center gap-3 py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Generating 2FA QR code...</p>
      </div>
    )
  }

  if (recoveryCodes) {
    return (
      <div className="grid gap-4">
        <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">2FA is active! Save your backup recovery codes.</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Each code works once if you ever lose access to your authenticator app. They will not be
          shown again.
        </p>
        <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/50 p-3 font-mono text-sm">
          {recoveryCodes.map((rc) => (
            <div key={rc} className="text-center">
              {rc}
            </div>
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => copyText(recoveryCodes.join('\n'), setCopiedCodes)}
        >
          {copiedCodes ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
          {copiedCodes ? 'Copied recovery codes' : 'Copy all recovery codes'}
        </Button>
        <Button type="button" onClick={onCompleted}>
          I&apos;ve saved these codes — Continue
        </Button>
      </div>
    )
  }

  if (!setup) {
    return (
      <div className="grid gap-4">
        <p className="text-sm text-destructive">{error || 'Unable to load 2FA setup.'}</p>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Back to sign in
          </Button>
        )}
      </div>
    )
  }

  return (
    <form className="grid gap-4" onSubmit={handleConfirm}>
      <p className="text-sm text-muted-foreground">
        Scan this QR code with Google Authenticator, Authy, Bitwarden, or any TOTP app, then enter
        the 6-digit code to finish setup.
      </p>

      <div className="flex justify-center rounded-lg border bg-white p-3">
        <img
          src={setup.qr_svg_data_uri}
          alt="TOTP 2FA QR Code"
          className="h-48 w-48"
        />
      </div>

      <div className="grid gap-1.5">
        <Label className="text-xs text-muted-foreground">Manual setup key</Label>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded bg-muted px-2.5 py-1.5 font-mono text-xs">
            {setup.secret}
          </code>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-8 w-8 shrink-0"
            onClick={() => copyText(setup.secret, setCopiedSecret)}
            title="Copy secret key"
          >
            {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="totp-setup-code">6-digit authenticator code</Label>
        <Input
          id="totp-setup-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={submitting}
          required
        />
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
        )}
        <Button type="submit" className="flex-1" disabled={submitting}>
          {submitting ? 'Verifying...' : 'Confirm & Enable 2FA'}
        </Button>
      </div>
    </form>
  )
}
