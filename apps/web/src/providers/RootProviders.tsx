'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { CodeInspectorClient } from '@/components/code-inspector/CodeInspectorClient'
import { ThemeProvider } from '@/providers/ThemeProvider'

/**
 * What every page needs: light or dark, and in development the way from a part to its source.
 *
 * Nothing here knows an account. A person who only reads the public pages gets no cookie and no
 * request to the sign-in service; those come with the layout of `(account)`.
 * @example <RootProviders>{children}</RootProviders>
 */
export function RootProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  // A hidden page of the Mac app, which shows nothing.
  if (pathname === '/desktop-auth') return <>{children}</>
  return (
    <ThemeProvider>
      <CodeInspectorClient />
      {children}
    </ThemeProvider>
  )
}
