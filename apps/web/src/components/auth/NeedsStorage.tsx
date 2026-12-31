'use client'

import type { ReactNode } from 'react'

import { useMounted } from '@/hooks/use-mounted'
import { openStorage } from '@/lib/openStorage'

/**
 * Shows a sign-in page, or why it cannot work in this browser.
 *
 * Clerk keeps the sign-in in cookies and localStorage. Without them its form never loads and never
 * says so. The `/login` and `/sign-up` pages wrap themselves in it.
 * @param children - The page with the form.
 * @example <NeedsStorage><LoginForm /></NeedsStorage>
 */
export function NeedsStorage({ children }: { children: ReactNode }): ReactNode {
  const isMounted = useMounted()
  // The server cannot know, so the first render is the same as there.
  if (!isMounted || openStorage()) return children
  return (
    <div className="flex min-h-screen items-center justify-center">
      <p role="alert" className="max-w-sm px-4 text-center text-sm">
        This browser blocks cookies and site data, and CoreLive needs them to
        sign you in. Allow them for this site, then reload the page.
      </p>
    </div>
  )
}
