import * as React from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { UserPlus } from 'lucide-react'

import { AuthCard, FormError } from '@/components/auth/auth-card'
import { TotpEnrollmentPanel } from '@/components/auth/totp-enrollment-panel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { claimInvite } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { parseInviteSearch } from '@/lib/search-params'
import { extractApiError } from '@/lib/utils'

/** Must match the API's minimum password length for invite claims. */
const MIN_PASSWORD_LENGTH = 10

export const Route = createFileRoute('/invite')({
  validateSearch: parseInviteSearch,
  head: () => ({ meta: [{ title: 'Activate account · MuSync' }] }),
  component: InvitePage,
})

/** Invite onboarding: claim token + choose password → mandatory TOTP enrollment. */
function InvitePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [claim, setClaim] = React.useState<{ challengeToken: string; username: string } | null>(
    null,
  )

  return (
    <AuthCard
      icon={<UserPlus />}
      title={claim ? `Set Up 2FA for ${claim.username}` : 'Activate Family Account'}
      description={
        claim
          ? 'Scan the QR code below to finish activating your account.'
          : 'Enter your one-time family invite code and choose a strong password.'
      }
    >
      {claim ? (
        <TotpEnrollmentPanel
          challengeToken={claim.challengeToken}
          onCompleted={async () => {
            await queryClient.invalidateQueries({ queryKey: queryKeys.authMe })
            navigate({ to: '/', search: { q: '', source: 'catalog', limit: 10 }, replace: true })
          }}
        />
      ) : (
        <ClaimInviteForm onClaimed={setClaim} />
      )}
    </AuthCard>
  )
}

function ClaimInviteForm({
  onClaimed,
}: {
  onClaimed: (claim: { challengeToken: string; username: string }) => void
}) {
  const search = Route.useSearch()
  const [token, setToken] = React.useState(search.token || '')
  const [prevSearchToken, setPrevSearchToken] = React.useState(search.token)
  const [displayName, setDisplayName] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  // Keep the field in sync when the invite link changes while the page stays mounted
  // (derived-state pattern instead of an effect, to avoid an extra render pass).
  if (search.token !== prevSearchToken) {
    setPrevSearchToken(search.token)
    if (search.token) setToken(search.token)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`)
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      const res = await claimInvite(token.trim(), password, displayName.trim() || undefined)
      setPassword('')
      setConfirmPassword('')
      onClaimed({ challengeToken: res.challenge_token, username: res.username })
    } catch (err) {
      setError(extractApiError(err, 'Failed to claim invite'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="grid gap-4" onSubmit={handleSubmit}>
      <div className="grid gap-2">
        <Label htmlFor="invite-token">Invite Code</Label>
        <Input
          id="invite-token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste invite token"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={submitting}
          required
        />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="display-name">Display Name (optional)</Label>
        <Input
          id="display-name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="e.g. Alice"
          autoComplete="nickname"
          disabled={submitting}
        />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="new-password">Password (min {MIN_PASSWORD_LENGTH} characters)</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          required
        />
      </div>

      <div className="grid gap-2">
        <Label htmlFor="confirm-password">Confirm Password</Label>
        <Input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={submitting}
          required
        />
      </div>

      <FormError message={error} />

      <Button type="submit" disabled={submitting}>
        {submitting ? 'Creating account...' : 'Continue to 2FA Setup'}
      </Button>

      <div className="text-center text-xs text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" search={{ redirect: '' }} className="underline hover:text-foreground">
          Sign in
        </Link>
      </div>
    </form>
  )
}
