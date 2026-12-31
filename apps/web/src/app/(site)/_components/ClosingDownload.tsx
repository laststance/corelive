import { cn } from '@/lib/utils'

import type { MacRelease } from '../download/latestMacRelease'

import { DownloadButton } from './DownloadButton'

/**
 * The end of the start page, of the download page and of the help: the promise, and the button once more.
 * @param release - The newest release, or null when it is unknown.
 * @param isQuiet - A section like the others, for a page that is not about the download, such as the help.
 * @example <ClosingDownload release={release} />
 */
export function ClosingDownload({
  release,
  isQuiet = false,
}: {
  release: MacRelease | null
  isQuiet?: boolean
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
    </section>
  )
}
