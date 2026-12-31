import type { MacRelease } from '../download/latestMacRelease'

import { DownloadButton } from './DownloadButton'

/**
 * The end of the start page and of the download page: the promise, and the button once more.
 * @param release - The newest release, or null when it is unknown.
 * @example <ClosingDownload release={release} />
 */
export function ClosingDownload({ release }: { release: MacRelease | null }) {
  return (
    <section aria-labelledby="first-line" className="pt-20 md:pt-28">
      <h2 id="first-line" className="type-hero text-balance">
        Write your first line.
      </h2>
      <div className="mt-8">
        <DownloadButton release={release} />
      </div>
    </section>
  )
}
