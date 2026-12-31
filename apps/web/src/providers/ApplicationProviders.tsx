'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { Toaster } from '@/components/ui/sonner'
import { ElectronAuthProvider } from '@/lib/orpc/electron-auth-provider'
import { QueryClientProvider } from '@/providers/QueryClientProvider'

/**
 * What the pages with an account need: the queries of the account, the sign-in of the Mac app, and
 * messages in the corner. The layout of `(account)` renders it inside Clerk's provider.
 *
 * The hidden page `/desktop-auth` gives tokens to the Mac app and needs none of it.
 * @example <ApplicationProviders>{children}</ApplicationProviders>
 */
export function ApplicationProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (pathname === '/desktop-auth') return <>{children}</>
  return (
    <QueryClientProvider>
      <ElectronAuthProvider>{children}</ElectronAuthProvider>
      <Toaster />
    </QueryClientProvider>
  )
}
