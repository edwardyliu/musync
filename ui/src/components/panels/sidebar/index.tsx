import { useMemo, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTheme } from 'next-themes'
import { useNavigate } from '@tanstack/react-router'
import { Menu, ChevronRight, Sun, Moon, Music2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'

import { useStore } from '@/store/useStore'
import { getDownloadHistory, scanLibrary } from '@/lib/api'
import { extractApiError, cn } from '@/lib/utils'
import { useAuth } from '@/components/auth-guard'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet'
import { DownloadDetailsModal } from '@/components/modals/download-details-modal'
import { FamilyAdminModal } from '@/components/modals/family-admin-modal'
import type { DownloadHistoryItem, SearchHistoryItem, SearchSource } from '@/types'
import { HistoryList } from './history-list'
import { DownloadList } from './download-list'
import { SidebarHeader } from './sidebar-header'
import { SidebarFooter } from './sidebar-footer'

const emptySubscribe = () => () => {}
const useIsMounted = () =>
  useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  )

export function Sidebar() {
  const { user } = useAuth()
  const { theme, setTheme } = useTheme()
  const { searchHistory, pendingDownloads, clearSearchHistory, clearPendingDownloads } = useStore()
  const [isOpen, setIsOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [selectedDownload, setSelectedDownload] = useState<DownloadHistoryItem | null>(null)
  const isMounted = useIsMounted()
  const navigate = useNavigate()

  const { data: serverDownloads = [] } = useQuery({
    queryKey: ['downloads', 'history'],
    queryFn: () => getDownloadHistory(50),
    staleTime: 15_000,
  })

  const downloads: DownloadHistoryItem[] = useMemo(() => {
    const mappedServer: DownloadHistoryItem[] = serverDownloads.map((entry) => ({
      id: `srv-${entry.id}`,
      timestamp: Date.parse(entry.created_at) || 0,
      status: entry.status,
      trackName: entry.title,
      artist: entry.artist,
      category: entry.category,
      libraryScope: entry.library_scope,
      relativePath: entry.relative_path,
      message: entry.message,
    }))
    const local = isMounted ? pendingDownloads : []
    return [...local, ...mappedServer].slice(0, 50)
  }, [isMounted, pendingDownloads, serverDownloads])

  const history = isMounted ? searchHistory : []

  const handleHistoryClick = (query: string, source: SearchSource, limit: number) => {
    navigate({
      to: '/',
      search: {
        q: query,
        source,
        limit,
      },
    })
    setIsOpen(false)
  }

  const handleMobileScan = async () => {
    setScanning(true)
    try {
      const res = await scanLibrary()
      if (res.success) {
        toast.success(res.message || 'Navidrome scan initiated')
      } else {
        toast.warning(res.message || 'Navidrome scan not configured')
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to initiate scan'))
    } finally {
      setScanning(false)
    }
  }

  return (
    <>
      {/* Dedicated mobile top bar for iPhone mini -> iPhone Pro Max (<768px) */}
      {/* Keep safe-top on the outer header so env(safe-area-inset-top) extends the header
          background behind the iOS status bar / Dynamic Island without squishing h-14 */}
      <header className="safe-top safe-x shrink-0 border-b bg-card/85 backdrop-blur-md md:hidden">
        <div className="flex h-14 items-center justify-between px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Sheet open={isOpen} onOpenChange={setIsOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0" aria-label="Open menu">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" hideCloseButton className="w-[85vw] max-w-80 p-0">
                <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                <SidebarContent
                  searchHistory={history}
                  downloadHistory={downloads}
                  onHistoryClick={handleHistoryClick}
                  onDownloadClick={setSelectedDownload}
                  onClearHistory={clearSearchHistory}
                  onClearPending={clearPendingDownloads}
                  onOpenAdmin={() => {
                    setIsOpen(false)
                    setAdminOpen(true)
                  }}
                  onClose={() => setIsOpen(false)}
                  isCollapsed={false}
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
            {isMounted && (
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10"
              onClick={handleMobileScan}
              disabled={scanning}
              aria-label="Trigger Navidrome library scan"
            >
              <RefreshCw className={cn('h-4 w-4', scanning && 'animate-spin')} />
            </Button>
          </div>
        </div>
      </header>

      {/* Tablet (iPad mini / iPad) & Desktop sidebar (>=768px) */}
      <aside
        className={cn(
          'hidden h-dvh shrink-0 flex-col border-r bg-card transition-all duration-300 md:flex',
          isCollapsed ? 'w-16' : 'md:w-64 lg:w-72 xl:w-80',
        )}
      >
        <SidebarContent
          searchHistory={history}
          downloadHistory={downloads}
          onHistoryClick={handleHistoryClick}
          onDownloadClick={setSelectedDownload}
          onClearHistory={clearSearchHistory}
          onClearPending={clearPendingDownloads}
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
}: {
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
}) {
  const { theme, setTheme } = useTheme()
  const mounted = useIsMounted()

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }

  return (
    <div className="safe-top safe-bottom flex h-full flex-col bg-card text-card-foreground">
      <SidebarHeader
        isCollapsed={isCollapsed}
        onToggleCollapse={onToggleCollapse}
        onClose={onClose}
        mounted={mounted}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2 p-2">
            {onToggleCollapse && (
              <Button variant="ghost" size="icon" onClick={onToggleCollapse} className="h-9 w-9">
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
            {mounted && (
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleTheme}
                className="h-9 w-9"
                title="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>
            )}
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
