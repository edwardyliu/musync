import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

const COPIED_RESET_MS = 2000

/**
 * Copy text with toast feedback; `copied` flips back to false after 2s.
 *
 * The Clipboard API only exists in secure contexts (HTTPS or localhost) and iOS
 * requires a direct user gesture, so always call `copy` from a click handler.
 */
export function useCopyToClipboard(successMessage = 'Copied to clipboard') {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = useCallback(
    async (value: string) => {
      try {
        await navigator.clipboard.writeText(value)
        setCopied(true)
        toast.success(successMessage)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS)
      } catch {
        toast.error('Unable to copy automatically; please copy manually')
      }
    },
    [successMessage],
  )

  return { copied, copy }
}
