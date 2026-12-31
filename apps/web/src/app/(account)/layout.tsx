import { ClerkProvider } from '@clerk/nextjs'
import type { ReactNode } from 'react'

import { CLERK_APPEARANCE, CLERK_TEXTS } from '@/lib/clerkLook'
import { ApplicationProviders } from '@/providers/ApplicationProviders'

/**
 * Layout of every page that has to do with an account: CoreLive Dashboard, signing in and up, and the
 * pages through which the Mac app signs in.
 *
 * They share one layout, so that going from the sign-in to the Dashboard keeps Clerk running. The
 * public pages stand outside: whoever reads them gets no cookie of Clerk.
 */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider appearance={CLERK_APPEARANCE} localization={CLERK_TEXTS}>
      <ApplicationProviders>{children}</ApplicationProviders>
    </ClerkProvider>
  )
}
