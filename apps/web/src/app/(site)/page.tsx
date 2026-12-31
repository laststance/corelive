import type { Metadata } from 'next'

import { cn } from '@/lib/utils'

import { DownloadButton } from './_components/DownloadButton'
import { SITE_WIDTH_CLASS } from './_components/siteWidth'
import { describeDownload } from './download/formatRelease'
import { getLatestMacRelease } from './download/latestMacRelease'
import { CORELIVE_SENTENCE } from './sentence'

export const metadata: Metadata = {
  // The root layout would add the name of the Dashboard to a plain title.
  title: { absolute: 'CoreLive, the done notepad for Mac' },
  alternates: { canonical: '/' },
}

/** Start page: what CoreLive is, and the download. */
export default async function StartPage() {
  const release = await getLatestMacRelease()
  return (
    <div
      className={cn(
        SITE_WIDTH_CLASS,
        'flex flex-col items-start gap-8 py-24 md:py-40',
      )}
    >
      <div className="space-y-4">
        <h1 className="type-hero text-balance">
          Write a line. Finish it. It stays.
        </h1>
        <p className="type-lead max-w-[45ch] text-pretty text-muted-foreground">
          {CORELIVE_SENTENCE}
        </p>
      </div>
      <DownloadButton details={describeDownload(release)} />
      <p className="type-small text-muted-foreground">
        Free to use. You need no account.
      </p>
    </div>
  )
}
