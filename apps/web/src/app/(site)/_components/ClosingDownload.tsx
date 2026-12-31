import { DownloadButton } from './DownloadButton'

/**
 * The end of the start page and of the download page: the promise, and the button once more.
 * @param version - Version and size of the newest release, or null when it is unknown.
 * @example <ClosingDownload version="Version 0.33.0, 128 MB" />
 */
export function ClosingDownload({ version }: { version: string | null }) {
  return (
    <section aria-labelledby="first-line" className="pt-20 md:pt-28">
      <h2 id="first-line" className="type-hero text-balance">
        Write your first line.
      </h2>
      <div className="mt-8">
        <DownloadButton version={version} />
      </div>
    </section>
  )
}
