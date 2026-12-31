import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { SiteFooter } from './_components/SiteFooter'
import { SiteHeader } from './_components/SiteHeader'
import { CORELIVE_SENTENCE } from './sentence'

export const metadata: Metadata = {
  title: { template: '%s | CoreLive', default: 'CoreLive' },
  description: CORELIVE_SENTENCE,
}

/** Frame of the public pages: the start page and everything a visitor reads without an account. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      {/* The first stop of the keyboard, before the links of the header. */}
      <a
        href="#content"
        className="focus:not-sr-only! focus:fixed! focus:px-4! focus:py-2! sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:left-4 focus:top-4"
      >
        Skip to the content
      </a>
      <SiteHeader />
      <main id="content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <SiteFooter />
    </div>
  )
}
