import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Folder, LogOut, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-guard'

interface SidebarFooterProps {
  isCollapsed: boolean
  onOpenAdmin: () => void
}

export function SidebarFooter({ isCollapsed, onOpenAdmin }: SidebarFooterProps) {
  const { user, signOut } = useAuth()

  return (
    <div
      className={cn('mt-auto space-y-2 border-t p-3', isCollapsed && 'flex flex-col items-center')}
    >
      {!isCollapsed && (
        <div className="rounded-md bg-muted/50 px-2.5 py-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium">{user.display_name}</span>
            <Badge variant="secondary" className="text-[10px]">
              {user.role}
            </Badge>
          </div>
          <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
            <Folder className="h-3 w-3 shrink-0" />
            <span className="truncate">/{user.folder_name}</span>
          </div>
        </div>
      )}

      {user.role === 'admin' && (
        <Button
          variant="ghost"
          className={cn(
            'w-full justify-start text-muted-foreground hover:text-foreground',
            isCollapsed && 'w-auto justify-center px-2',
          )}
          onClick={onOpenAdmin}
          title="Manage family accounts & invites"
        >
          <Users className={cn('h-4 w-4', !isCollapsed && 'mr-2')} />
          {!isCollapsed && 'Family & Invites'}
        </Button>
      )}

      <Button
        variant="ghost"
        className={cn(
          'w-full justify-start text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
          isCollapsed && 'w-auto justify-center px-2',
        )}
        onClick={() => void signOut()}
        title="Sign out"
      >
        <LogOut className={cn('h-4 w-4', !isCollapsed && 'mr-2')} />
        {!isCollapsed && 'Sign out'}
      </Button>
    </div>
  )
}
