import Link from 'next/link'

import { cn } from '@/lib/utils'

import type { MacRelease } from '../download/latestMacRelease'

import { DownloadButton } from './DownloadButton'
import { STANDALONE_LINK_CLASS } from './textLink'

/**
 * The end of the start page, of the download page and of the help: the promise, and the button once more.
 * @param release - The newest release, or null when it is unknown.
 * @param isQuiet - A section like the others, for a page that is not about the download, such as the help.
 * @param hasStepsLink - A way to the three steps, for a page that does not have them.
 * @example <ClosingDownload release={release} />
 */
export function ClosingDownload({
  release,
  isQuiet = false,
  hasStepsLink = false,
}: {
  release: MacRelease | null
  isQuiet?: boolean
  hasStepsLink?: boolean
}) {
  return (
    <section
      aria-labelledby="first-line"
      className={isQuiet ? 'mt-14 border-t pt-10' : 'pt-20 md:pt-28'}
    >
      <h2
        id="first-line"
        className={cn('text-balance', isQuiet ? 'type-h2' : 'type-hero')}
      >
        Write your first line.
      </h2>
      <div className="mt-8">
        <DownloadButton release={release} />
      </div>
      {hasStepsLink && (
        <p className="type-body mt-4">
          <Link href="/download#steps" className={STANDALONE_LINK_CLASS}>
            How to install it
          </Link>
        </p>
      )}
    </section>
  )
}
