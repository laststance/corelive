import { ClerkProvider } from '@clerk/nextjs'
import type { Metadata } from 'next'
import type * as React from 'react'

import '@/globals.css'

import { CLERK_APPEARANCE, CLERK_TEXTS } from '@/lib/clerkLook'
import { ApplicationProviders } from '@/providers/ApplicationProviders'

export const metadata: Metadata = {
  // Shared links and canonical addresses need a full address; corelive.app redirects here.
  metadataBase: new URL('https://www.corelive.app'),
  title: {
    template: '%s | CoreLive Dashboard',
    default: 'CoreLive Dashboard',
  },
  description:
    'See what you finished today, and every finished line of the year.',
}

interface RootLayoutProps {
  children: Readonly<React.ReactNode>
}

const RootLayout: React.FC<RootLayoutProps> = ({ children }) => {
  return (
    <ClerkProvider appearance={CLERK_APPEARANCE} localization={CLERK_TEXTS}>
      <html lang="en" suppressHydrationWarning>
        {/* No font-family class: the stock shadcn/Tailwind system stacks apply
            (`--font-sans` / `--font-mono` defaults); no web font is loaded. */}
        <body className="mx-auto min-h-screen antialiased">
          <ApplicationProviders>{children}</ApplicationProviders>
        </body>
      </html>
    </ClerkProvider>
  )
}

export default RootLayout
