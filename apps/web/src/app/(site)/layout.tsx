import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { OfflineNotice } from '@/components/OfflineNotice'

import { SiteFooter } from './_components/SiteFooter'
import { SiteHeader } from './_components/SiteHeader'
import { SkipLink } from './_components/SkipLink'
import { CORELIVE_SENTENCE } from './sentence'

export const metadata: Metadata = {
  title: { template: '%s | CoreLive', default: 'CoreLive' },
  description: CORELIVE_SENTENCE,
}

/** Frame of the public pages: the start page and everything a visitor reads without an account. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SkipLink />
      <SiteHeader />
      <main id="content" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <SiteFooter />
      <OfflineNotice />
    </div>
  )
}
