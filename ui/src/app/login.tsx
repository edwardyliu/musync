import * as React from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, Shield } from 'lucide-react'

import { AuthCard, FormError } from '@/components/auth/auth-card'
import { TotpEnrollmentPanel } from '@/components/auth/totp-enrollment-panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getAuthStatus, loginWithPassword, verifyTotpLogin } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { parseLoginSearch } from '@/lib/search-params'
import { extractApiError, sanitizeRedirectPath } from '@/lib/utils'

export const Route = createFileRoute('/login')({
  validateSearch: parseLoginSearch,
  head: () => ({ meta: [{ title: 'Sign in · MuSync' }] }),
  component: LoginPage,
})

/** Login is a two-step flow: password → (TOTP verify | first-time TOTP enrollment). */
type LoginStep =
  | { kind: 'password' }
  | { kind: 'totp_verify'; challengeToken: string }
  | { kind: 'totp_setup'; challengeToken: string }

const STEP_COPY: Record<LoginStep['kind'], { title: string; description: string }> = {
  password: {
    title: 'Sign in to MuSync',
    description: 'Family-only self-hosted music & podcast manager',
  },
  totp_verify: {
    title: 'Two-Factor Verification',
    description: 'Enter the 6-digit code from your authenticator app or a backup code.',
  },
  totp_setup: {
    title: 'Set Up Authenticator 2FA',
    description: 'Two-factor authentication is required before accessing MuSync.',
  },
}

function LoginPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [step, setStep] = React.useState<LoginStep>({ kind: 'password' })
  const [error, setError] = React.useState<string | null>(null)

  const targetPath = sanitizeRedirectPath(search.redirect)

  // Skip the form entirely if the browser already holds a valid session cookie.
  React.useEffect(() => {
    getAuthStatus()
      .then((res) => {
        if (res.authenticated) navigate({ to: targetPath, replace: true })
      })
      .catch(() => {
        // Not signed in (or offline) — stay on the form.
      })
  }, [navigate, targetPath])

  const finishAuth = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.authMe })
    navigate({ to: targetPath, replace: true })
  }

  const backToPassword = () => {
    setStep({ kind: 'password' })
    setError(null)
  }

  const copy = STEP_COPY[step.kind]

  return (
    <AuthCard
      icon={step.kind === 'password' ? <KeyRound /> : <Shield />}
      title={copy.title}
      description={copy.description}
    >
      {step.kind === 'password' && (
        <PasswordForm
          error={error}
          setError={setError}
          onChallenge={setStep}
          onAuthenticated={finishAuth}
        />
      )}

      {step.kind === 'totp_verify' && (
        <TotpVerifyForm
          challengeToken={step.challengeToken}
          error={error}
          setError={setError}
          onBack={backToPassword}
          onVerified={finishAuth}
        />
      )}

      {step.kind === 'totp_setup' && (
        <TotpEnrollmentPanel
          challengeToken={step.challengeToken}
          onCompleted={finishAuth}
          onCancel={backToPassword}
        />
      )}
    </AuthCard>
  )
}

interface StepFormProps {
  error: string | null
  setError: (message: string | null) => void
}

function PasswordForm({
  error,
  setError,
  onChallenge,
  onAuthenticated,
}: StepFormProps & {
  onChallenge: (step: LoginStep) => void
  onAuthenticated: () => Promise<void>
}) {
  const [username, setUsername] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const result = await loginWithPassword(username.trim(), password)
      setPassword('')
      if (result.status === 'totp_setup_required' && result.challenge_token) {
        onChallenge({ kind: 'totp_setup', challengeToken: result.challenge_token })
      } else if (result.status === 'totp_required' && result.challenge_token) {
        onChallenge({ kind: 'totp_verify', challengeToken: result.challenge_token })
      } else {
        await onAuthenticated()
      }
    } catch (err) {
      setError(extractApiError(err, 'Invalid username or password'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="grid gap-4" onSubmit={handleSubmit}>
      <div className="grid gap-2">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          disabled={submitting}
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
          enterKeyHint="go"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          required
        />
      </div>

      <FormError message={error} />

      <Button type="submit" disabled={submitting}>
        {submitting ? 'Checking credentials...' : 'Continue'}
      </Button>

      <div className="text-center text-xs text-muted-foreground">
        Have a family invite code?{' '}
        <Link to="/invite" search={{ token: '' }} className="underline hover:text-foreground">
          Activate your account
        </Link>
      </div>
    </form>
  )
}

function TotpVerifyForm({
  challengeToken,
  error,
  setError,
  onBack,
  onVerified,
}: StepFormProps & {
  challengeToken: string
  onBack: () => void
  onVerified: () => Promise<void>
}) {
  const [code, setCode] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await verifyTotpLogin(challengeToken, code.trim())
      await onVerified()
    } catch (err) {
      setError(extractApiError(err, 'Invalid 2FA code'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="grid gap-4" onSubmit={handleSubmit}>
      <div className="grid gap-2">
        <Label htmlFor="totp-code">Authenticator or backup code</Label>
        {/* inputMode="text" (not numeric) because backup codes are alphanumeric XXXX-XXXX. */}
        <Input
          id="totp-code"
          inputMode="text"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="123456 or XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={submitting}
          required
        />
      </div>

      <FormError message={error} />

      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={submitting}>
          Back
        </Button>
        <Button type="submit" className="flex-1" disabled={submitting}>
          {submitting ? 'Verifying...' : 'Sign in'}
        </Button>
      </div>
    </form>
  )
}
