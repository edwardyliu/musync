import * as React from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { UserPlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TotpEnrollmentPanel } from '@/components/auth-guard'
import { claimInvite } from '@/lib/api'
import { extractApiError } from '@/lib/utils'

const searchSchema = z.object({
  token: z.string().optional().catch(''),
})

export const Route = createFileRoute('/invite')({
  validateSearch: (search) => searchSchema.parse(search),
  component: InvitePage,
})

function InvitePage() {
  const search = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [token, setToken] = React.useState(search.token || '')
  const [prevSearchToken, setPrevSearchToken] = React.useState(search.token)
  const [displayName, setDisplayName] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null)
  const [claimedUsername, setClaimedUsername] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  if (search.token !== prevSearchToken) {
    setPrevSearchToken(search.token)
    if (search.token) setToken(search.token)
  }

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (password.length < 10) {
      setError('Password must be at least 10 characters long.')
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
      setClaimedUsername(res.username)
      setChallengeToken(res.challenge_token)
    } catch (err) {
      setError(extractApiError(err, 'Failed to claim invite'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="safe-top safe-bottom safe-x flex min-h-dvh flex-col bg-background">
      <div className="flex flex-1 items-center justify-center px-4 py-8">
        <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-primary/10 p-2">
              <UserPlus className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle>
                {challengeToken ? `Set Up 2FA for ${claimedUsername}` : 'Activate Family Account'}
              </CardTitle>
              <CardDescription>
                {challengeToken
                  ? 'Scan the QR code below to finish activating your account.'
                  : 'Enter your one-time family invite code and choose a strong password.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {challengeToken ? (
            <TotpEnrollmentPanel
              challengeToken={challengeToken}
              onCompleted={async () => {
                await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
                navigate({ to: '/', search: { q: '', source: 'catalog', limit: 10 }, replace: true })
              }}
            />
          ) : (
            <form className="grid gap-4" onSubmit={handleClaim}>
              <div className="grid gap-2">
                <Label htmlFor="invite-token">Invite Code</Label>
                <Input
                  id="invite-token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste invite token"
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
                  disabled={submitting}
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="new-password">Password (min 10 characters)</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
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

              {error ? <p className="text-sm text-destructive">{error}</p> : null}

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
          )}
        </CardContent>
      </Card>
      </div>
    </div>
  )
}
