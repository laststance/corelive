'use client'

import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'
import { openStorage } from '@/lib/openStorage'

/**
 * Shows a sign-in page, or why it cannot work in this browser.
 *
 * Clerk keeps the sign-in in cookies and localStorage. Without them its form never loads and never
 * says so. {@link AuthPage} wraps both forms in it.
 * @param children - The page with the form.
 * @example <NeedsStorage><LoginForm /></NeedsStorage>
 */
export function NeedsStorage({ children }: { children: ReactNode }): ReactNode {
  const isMounted = useMounted()
  // The server cannot know, so the first render is the same as there.
  if (!isMounted || openStorage()) return children
  return (
    <div className="space-y-2">
      <h1 className="type-h2 font-semibold">This browser blocks sign-in</h1>
      <p role="alert" className="type-body text-muted-foreground">
        This browser blocks cookies and site data, and CoreLive needs them to
        sign you in. Allow them for this site, then reload the page.
      </p>
      <Button
        type="button"
        className="mt-2"
        onClick={() => window.location.reload()}
      >
        Reload the page
      </Button>
    </div>
  )
}
