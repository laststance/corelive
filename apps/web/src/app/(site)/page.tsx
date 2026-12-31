import type { Metadata } from 'next'
import Link from 'next/link'

import { DownloadButton } from './_components/DownloadButton'
import { describeDownload } from './download/formatRelease'
import { getLatestMacRelease } from './download/latestMacRelease'

export const metadata: Metadata = {
  // The root layout would add the name of the Dashboard to a plain title.
  title: { absolute: 'CoreLive, a small text editor for Mac' },
  alternates: { canonical: '/' },
}

/** Start page: what CoreLive is, and the download. */
export default async function StartPage() {
  const release = await getLatestMacRelease()
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start gap-8 px-4 py-24 md:py-40">
      <div className="space-y-4">
        <h1 className="type-hero text-balance leading-[1.05] tracking-tight">
          Write a line. Finish it. It stays.
        </h1>
        <p className="max-w-[45ch] text-pretty text-lg text-muted-foreground">
          CoreLive is a small text editor for Mac. Press ⌘ Enter, and the line
          is finished and kept with its day.
        </p>
      </div>
      <DownloadButton details={describeDownload(release)} />
      <p className="type-small text-muted-foreground">
        You already use CoreLive Dashboard?{' '}
        <Link
          href="/login"
          className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Sign in
        </Link>
      </p>
    </div>
  )
}
