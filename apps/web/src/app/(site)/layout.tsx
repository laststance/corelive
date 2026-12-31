import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { SiteFooter } from './_components/SiteFooter'
import { SiteHeader } from './_components/SiteHeader'

export const metadata: Metadata = {
  title: { template: '%s | CoreLive', default: 'CoreLive' },
  description:
    'A small text editor for Mac. Write a line, press Command+Enter, and it is kept with its day.',
}

/** Frame of the public pages: the start page and everything a visitor reads without an account. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
