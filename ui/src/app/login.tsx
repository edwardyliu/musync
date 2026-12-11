import * as React from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { Music2, Shield } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TotpEnrollmentPanel } from '@/components/auth-guard'
import { getAuthStatus, loginWithPassword, verifyTotpLogin } from '@/lib/api'
import { extractApiError, sanitizeRedirectPath } from '@/lib/utils'

const searchSchema = z.object({
  redirect: z.string().optional().catch(''),
})

export const Route = createFileRoute('/login')({
  validateSearch: (search) => searchSchema.parse(search),
  component: LoginPage,
})

type LoginStep =
  | { kind: 'password' }
  | { kind: 'totp_verify'; challengeToken: string }
  | { kind: 'totp_setup'; challengeToken: string }

function LoginPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [step, setStep] = React.useState<LoginStep>({ kind: 'password' })
  const [username, setUsername] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [totpCode, setTotpCode] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  const targetPath = sanitizeRedirectPath(search.redirect)

  // Redirect immediately if user already holds a valid session cookie
  React.useEffect(() => {
    getAuthStatus()
      .then((res) => {
        if (res.authenticated) {
          navigate({ to: targetPath, replace: true })
        }
      })
      .catch(() => {
        // Not signed in
      })
  }, [navigate, targetPath])

  const finishAuth = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
    navigate({ to: targetPath, replace: true })
  }

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)
    try {
      const result = await loginWithPassword(username.trim(), password)
      setPassword('')
      if (result.status === 'totp_setup_required' && result.challenge_token) {
        setStep({ kind: 'totp_setup', challengeToken: result.challenge_token })
      } else if (result.status === 'totp_required' && result.challenge_token) {
        setStep({ kind: 'totp_verify', challengeToken: result.challenge_token })
      } else {
        await finishAuth()
      }
    } catch (err) {
      setError(extractApiError(err, 'Invalid username or password'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (step.kind !== 'totp_verify') return
    setError(null)
    setIsSubmitting(true)
    try {
      await verifyTotpLogin(step.challengeToken, totpCode)
      await finishAuth()
    } catch (err) {
      setError(extractApiError(err, 'Invalid 2FA code'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="safe-top safe-bottom safe-x flex min-h-dvh flex-col bg-background">
      <div className="flex flex-1 items-center justify-center px-4 py-8">
        <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-primary/10 p-2">
              {step.kind === 'password' ? (
                <Music2 className="h-5 w-5 text-primary" />
              ) : (
                <Shield className="h-5 w-5 text-primary" />
              )}
            </div>
            <div>
              <CardTitle>
                {step.kind === 'password' && 'Sign in to MuSync'}
                {step.kind === 'totp_verify' && 'Two-Factor Verification'}
                {step.kind === 'totp_setup' && 'Set Up Authenticator 2FA'}
              </CardTitle>
              <CardDescription>
                {step.kind === 'password' && 'Family-only self-hosted music & podcast manager'}
                {step.kind === 'totp_verify' &&
                  'Enter the 6-digit code from your authenticator app or a backup code.'}
                {step.kind === 'totp_setup' &&
                  'Two-factor authentication is required before accessing MuSync.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {step.kind === 'password' && (
            <form className="grid gap-4" onSubmit={handlePasswordSubmit}>
              <div className="grid gap-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              {error ? <p className="text-sm text-destructive">{error}</p> : null}

              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Checking credentials...' : 'Continue'}
              </Button>

              <div className="text-center text-xs text-muted-foreground">
                Have a family invite code?{' '}
                <Link to="/invite" search={{ token: '' }} className="underline hover:text-foreground">
                  Activate your account
                </Link>
              </div>
            </form>
          )}

          {step.kind === 'totp_verify' && (
            <form className="grid gap-4" onSubmit={handleTotpSubmit}>
              <div className="grid gap-2">
                <Label htmlFor="totp-code">Authenticator or backup code</Label>
                <Input
                  id="totp-code"
                  inputMode="text"
                  autoComplete="one-time-code"
                  placeholder="123456 or XXXX-XXXX"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>

              {error ? <p className="text-sm text-destructive">{error}</p> : null}

              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setStep({ kind: 'password' })
                    setTotpCode('')
                    setError(null)
                  }}
                  disabled={isSubmitting}
                >
                  Back
                </Button>
                <Button type="submit" className="flex-1" disabled={isSubmitting}>
                  {isSubmitting ? 'Verifying...' : 'Sign in'}
                </Button>
              </div>
            </form>
          )}

          {step.kind === 'totp_setup' && (
            <TotpEnrollmentPanel
              challengeToken={step.challengeToken}
              onCompleted={finishAuth}
              onCancel={() => {
                setStep({ kind: 'password' })
                setError(null)
              }}
            />
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
