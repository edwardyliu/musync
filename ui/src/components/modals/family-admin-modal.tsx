import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Check, RefreshCw, ShieldAlert, UserCheck, UserX, Users } from 'lucide-react'
import { toast } from 'sonner'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { adminCreateInvite, adminListUsers, adminResetUser2fa, adminSetUserActive } from '@/lib/api'
import { queryKeys } from '@/lib/query-keys'
import { extractApiError } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-guard'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'

/** Shareable claim link for an invite token (the token is single-use and expires in 48h). */
export function buildInviteUrl(origin: string, token?: string | null): string {
  return `${origin}/invite?token=${encodeURIComponent(token || '')}`
}

interface FamilyAdminModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Admin-only: create one-time family invites, reset 2FA, enable/disable accounts. */
export function FamilyAdminModal({ open, onOpenChange }: FamilyAdminModalProps) {
  const { user: currentUser } = useAuth()
  const queryClient = useQueryClient()

  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [folderName, setFolderName] = useState('')
  const [creating, setCreating] = useState(false)
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null)
  const { copied, copy } = useCopyToClipboard('Invite link copied')

  const { data: users = [], isLoading } = useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: adminListUsers,
    enabled: open && currentUser.role === 'admin',
  })

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreating(true)
    setCreatedInviteUrl(null)
    try {
      const invite = await adminCreateInvite({
        username: username.trim().toLowerCase(),
        display_name: displayName.trim() || undefined,
        folder_name: folderName.trim().toLowerCase() || undefined,
        role: 'member',
      })
      setCreatedInviteUrl(buildInviteUrl(window.location.origin, invite.token))
      setUsername('')
      setDisplayName('')
      setFolderName('')
      toast.success(`Invite created for ${invite.username}`)
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers })
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to create invite'))
    } finally {
      setCreating(false)
    }
  }

  const handleReset2fa = async (targetUsername: string) => {
    try {
      await adminResetUser2fa(targetUsername)
      toast.success(`2FA reset for ${targetUsername}`)
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers })
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to reset 2FA'))
    }
  }

  const handleToggleActive = async (targetUsername: string, nextActive: boolean) => {
    try {
      await adminSetUserActive(targetUsername, nextActive)
      toast.success(`${targetUsername} ${nextActive ? 'enabled' : 'disabled'}`)
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers })
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to update account status'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-[580px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Family Accounts & Invites
          </DialogTitle>
          <DialogDescription>
            Invite family members with their own private download folder and mandatory TOTP 2FA.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleCreateInvite} className="space-y-3 rounded-lg border p-3">
          <div className="text-sm font-medium">Generate One-Time Family Invite</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="inv-user" className="text-xs">
                Username
              </Label>
              <Input
                id="inv-user"
                placeholder="alice"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="inv-display" className="text-xs">
                Display Name
              </Label>
              <Input
                id="inv-display"
                placeholder="Alice"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="inv-folder" className="text-xs">
                Folder Slug
              </Label>
              <Input
                id="inv-folder"
                placeholder="alice (default)"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
              />
            </div>
          </div>

          <Button type="submit" size="sm" disabled={creating}>
            {creating ? 'Generating...' : 'Create Invite Link'}
          </Button>

          {createdInviteUrl && (
            <div className="space-y-1.5 rounded-md bg-muted p-2.5">
              <div className="text-xs font-medium">Share this one-time link (expires in 48h):</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate font-mono text-xs">{createdInviteUrl}</code>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-7 w-7"
                  onClick={() => void copy(createdInviteUrl)}
                  aria-label="Copy invite link"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
          )}
        </form>

        <div className="space-y-2">
          <div className="text-sm font-medium">Registered Family Members</div>
          <ScrollArea className="max-h-60 pr-2">
            {isLoading ? (
              <div className="py-4 text-center text-sm text-muted-foreground">Loading...</div>
            ) : (
              <div className="space-y-2">
                {users.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium">{member.display_name}</span>
                        <Badge variant="secondary" className="text-[10px]">
                          {member.role}
                        </Badge>
                        {!member.totp_enabled && (
                          <Badge variant="outline" className="text-[10px] text-amber-500">
                            <ShieldAlert className="mr-1 h-3 w-3" />
                            2FA pending
                          </Badge>
                        )}
                        {!member.is_active && (
                          <Badge variant="destructive" className="text-[10px]">
                            Disabled
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        @{member.username} • folder: <code>/{member.folder_name}</code>
                      </p>
                    </div>

                    {member.username !== currentUser.username && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          title="Reset 2FA"
                          aria-label={`Reset 2FA for ${member.username}`}
                          onClick={() => handleReset2fa(member.username)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          title={member.is_active ? 'Disable user' : 'Enable user'}
                          aria-label={`${member.is_active ? 'Disable' : 'Enable'} ${member.username}`}
                          onClick={() => handleToggleActive(member.username, !member.is_active)}
                        >
                          {member.is_active ? (
                            <UserX className="h-3.5 w-3.5 text-destructive" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5 text-green-500" />
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}
