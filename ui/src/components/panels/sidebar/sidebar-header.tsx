import { Button } from '@/components/ui/button'
import { ChevronLeft, Moon, Music2, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

interface SidebarHeaderProps {
  isCollapsed: boolean
  onToggleCollapse?: () => void
  mounted: boolean
  theme?: string
  onToggleTheme: () => void
}

export function SidebarHeader({
  isCollapsed,
  onToggleCollapse,
  mounted,
  theme,
  onToggleTheme,
}: SidebarHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center border-b p-4',
        isCollapsed ? 'flex-col gap-3' : 'justify-between',
      )}
    >
      <div className="flex items-center gap-2">
        <div className="rounded-lg bg-primary/10 p-1.5">
          <Music2 className="h-5 w-5 text-primary" />
        </div>
        {!isCollapsed && <span className="text-sm font-semibold tracking-tight">MuSync</span>}
      </div>
      {!isCollapsed && (
        <div className="flex items-center gap-1">
          {mounted && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onToggleTheme}
              className="h-8 w-8"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          )}
          {onToggleCollapse && (
            <Button variant="ghost" size="icon" onClick={onToggleCollapse} className="h-8 w-8">
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
