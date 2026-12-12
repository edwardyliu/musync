import type * as React from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface AuthCardProps {
  icon: React.ReactNode
  title: React.ReactNode
  description: React.ReactNode
  children: React.ReactNode
}

/**
 * Centered, safe-area-aware card used by the public auth pages (/login, /invite).
 * `min-h-dvh` (not `100vh`) keeps the card centered above the iOS keyboard and
 * dynamic toolbars.
 */
export function AuthCard({ icon, title, description, children }: AuthCardProps) {
  return (
    <div className="safe-top safe-bottom safe-x flex min-h-dvh flex-col bg-background">
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-primary/10 p-2 text-primary [&_svg]:h-5 [&_svg]:w-5">
                {icon}
              </div>
              <div>
                <CardTitle>
                  <h1>{title}</h1>
                </CardTitle>
                <CardDescription>{description}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
      </main>
    </div>
  )
}

/** Inline form error announced to screen readers. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="text-sm text-destructive" role="alert">
      {message}
    </p>
  )
}
