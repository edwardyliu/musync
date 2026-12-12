import { useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { ThemeProvider } from 'next-themes'

import { createQueryClient } from '@/lib/query-client'

/** Root client-side providers: theme (class-based, dark by default) + TanStack Query. */
export function Providers({ children }: { children: React.ReactNode }) {
  // One client per app instance (and per SSR request), never shared across requests.
  const [queryClient] = useState(createQueryClient)
  // next-themes injects an inline script that sets the theme class before first paint;
  // it must carry the per-request CSP nonce or the browser blocks it (see router.tsx).
  const nonce = useRouter().options.ssr?.nonce

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ThemeProvider>
  )
}
