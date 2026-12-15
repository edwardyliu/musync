import { ChevronLeft, X } from 'lucide-react'

import { BrandLogo } from '@/components/app/brand-logo'
import { ThemeToggle } from '@/components/app/theme-toggle'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface SidebarHeaderProps {
  isCollapsed: boolean
  /** Present on tablet/desktop (collapsible sidebar). */
  onToggleCollapse?: () => void
  /** Present on phones (slide-over sheet). */
  onClose?: () => void
}

export function SidebarHeader({ isCollapsed, onToggleCollapse, onClose }: SidebarHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center border-b px-4 py-3',
        isCollapsed ? 'flex-col gap-3' : 'justify-between',
      )}
    >
      <div className="flex items-center gap-2.5">
        <BrandLogo className="h-8 w-8 rounded-lg shadow-xs" decorative={!isCollapsed} />
        {!isCollapsed && <span className="text-sm font-semibold tracking-tight">MuSync</span>}
      </div>
      {!isCollapsed && (
        <div className="flex items-center gap-2">
          <ThemeToggle />
          {onToggleCollapse && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleCollapse}
              className="h-9 w-9"
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
          {onClose && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-9 w-9"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
