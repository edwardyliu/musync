import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ChevronRight, Menu, Music2, RefreshCw } from 'lucide-react'

import { ThemeToggle } from '@/components/app/theme-toggle'
import { useAuth } from '@/components/auth/auth-guard'
import { DownloadDetailsModal } from '@/components/modals/download-details-modal'
import { FamilyAdminModal } from '@/components/modals/family-admin-modal'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useIsMounted } from '@/hooks/use-is-mounted'
import { useLibraryScan } from '@/hooks/use-library-scan'
import { getDownloadHistory } from '@/lib/api'
import { mergeDownloadHistory, SIDEBAR_HISTORY_LIMIT } from '@/lib/download-history'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'
import { useStore } from '@/store/useStore'
import type { DownloadHistoryItem, SearchHistoryItem, SearchSource } from '@/types'

import { DownloadList } from './download-list'
import { HistoryList } from './history-list'
import { SidebarFooter } from './sidebar-footer'
import { SidebarHeader } from './sidebar-header'

/**
 * Navigation chrome. Phones (<768px) get a top app bar + slide-over sheet; tablets and
 * desktops get a persistent, collapsible left sidebar. Both render `SidebarContent`.
 */
export function Sidebar() {
  const { user } = useAuth()
  const searchHistory = useStore((s) => s.searchHistory)
  const pendingDownloads = useStore((s) => s.pendingDownloads)
  const clearSearchHistory = useStore((s) => s.clearSearchHistory)
  const clearPendingDownloads = useStore((s) => s.clearPendingDownloads)
  const [isOpen, setIsOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [selectedDownload, setSelectedDownload] = useState<DownloadHistoryItem | null>(null)
  const { scanning, scan } = useLibraryScan()
  // Persisted store data only exists client-side; render empty lists during SSR/hydration.
  const isMounted = useIsMounted()
  const navigate = useNavigate()

  const { data: serverDownloads = [] } = useQuery({
    queryKey: queryKeys.downloadHistory,
    queryFn: () => getDownloadHistory(SIDEBAR_HISTORY_LIMIT),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  })

  const downloads = useMemo(
    () => mergeDownloadHistory(isMounted ? pendingDownloads : [], serverDownloads),
    [isMounted, pendingDownloads, serverDownloads],
  )
  const history = isMounted ? searchHistory : []

  const handleHistoryClick = (query: string, source: SearchSource, limit: number) => {
    navigate({ to: '/', search: { q: query, source, limit } })
    setIsOpen(false)
  }

  const contentProps = {
    searchHistory: history,
    downloadHistory: downloads,
    onHistoryClick: handleHistoryClick,
    onDownloadClick: setSelectedDownload,
    onClearHistory: clearSearchHistory,
    onClearPending: clearPendingDownloads,
  }

  return (
    <>
      {/* Phone top bar (<768px). safe-top sits on the outer header so the background
          extends behind the iOS status bar / Dynamic Island without squashing h-14. */}
      <header className="safe-top safe-x shrink-0 border-b bg-card/85 backdrop-blur-md md:hidden">
        <div className="flex h-14 items-center justify-between px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Sheet open={isOpen} onOpenChange={setIsOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 shrink-0"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" hideCloseButton className="safe-left w-[85vw] max-w-80 p-0">
                <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                <SidebarContent
                  {...contentProps}
                  onOpenAdmin={() => {
                    setIsOpen(false)
                    setAdminOpen(true)
                  }}
                  onClose={() => setIsOpen(false)}
                />
              </SheetContent>
            </Sheet>

            <div className="flex min-w-0 items-center gap-2">
              <div className="rounded-lg bg-primary/10 p-1.5">
                <Music2 className="h-4 w-4 text-primary" />
              </div>
              <span className="truncate text-sm font-semibold tracking-tight">MuSync</span>
              <span className="hidden truncate rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground min-[390px]:inline">
                /{user.folder_name}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle className="h-10 w-10" />
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10"
              onClick={() => void scan()}
              disabled={scanning}
              aria-label="Trigger Navidrome library scan"
            >
              <RefreshCw className={cn('h-4 w-4', scanning && 'animate-spin')} />
            </Button>
          </div>
        </div>
      </header>

      {/* Tablet (iPad mini / iPad) & desktop sidebar (>=768px) */}
      <aside
        className={cn(
          'safe-left hidden h-dvh shrink-0 flex-col border-r bg-card transition-all duration-300 md:flex',
          isCollapsed ? 'w-16' : 'md:w-64 lg:w-72 xl:w-80',
        )}
      >
        <SidebarContent
          {...contentProps}
          onOpenAdmin={() => setAdminOpen(true)}
          isCollapsed={isCollapsed}
          onToggleCollapse={() => setIsCollapsed((prev) => !prev)}
        />
      </aside>

      <DownloadDetailsModal item={selectedDownload} onClose={() => setSelectedDownload(null)} />
      <FamilyAdminModal open={adminOpen} onOpenChange={setAdminOpen} />
    </>
  )
}

interface SidebarContentProps {
  searchHistory: SearchHistoryItem[]
  downloadHistory: DownloadHistoryItem[]
  onHistoryClick: (q: string, s: SearchSource, limit: number) => void
  onDownloadClick: (item: DownloadHistoryItem) => void
  onClearHistory: () => void
  onClearPending: () => void
  onOpenAdmin: () => void
  onClose?: () => void
  isCollapsed?: boolean
  onToggleCollapse?: () => void
}

function SidebarContent({
  searchHistory,
  downloadHistory,
  onHistoryClick,
  onDownloadClick,
  onClearHistory,
  onClearPending,
  onOpenAdmin,
  onClose,
  isCollapsed = false,
  onToggleCollapse,
}: SidebarContentProps) {
  return (
    <div className="safe-top safe-bottom flex h-full flex-col bg-card text-card-foreground">
      <SidebarHeader
        isCollapsed={isCollapsed}
        onToggleCollapse={onToggleCollapse}
        onClose={onClose}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2 p-2">
            {onToggleCollapse && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleCollapse}
                className="h-9 w-9"
                aria-label="Expand sidebar"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
            <ThemeToggle />
          </div>
        ) : (
          <Tabs defaultValue="downloads" className="flex min-h-0 flex-1 flex-col">
            <div className="px-4 pt-2">
              <TabsList className="w-full">
                <TabsTrigger value="downloads" className="flex-1">
                  Downloads
                </TabsTrigger>
                <TabsTrigger value="history" className="flex-1">
                  History
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent
              value="downloads"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
            >
              <DownloadList
                downloads={downloadHistory}
                onDownloadClick={onDownloadClick}
                onClearPending={onClearPending}
              />
            </TabsContent>
            <TabsContent
              value="history"
              className="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
            >
              <HistoryList
                history={searchHistory}
                onHistoryClick={onHistoryClick}
                onClearHistory={onClearHistory}
              />
            </TabsContent>
          </Tabs>
        )}
      </div>

      <SidebarFooter isCollapsed={isCollapsed} onOpenAdmin={onOpenAdmin} />
    </div>
  )
}
