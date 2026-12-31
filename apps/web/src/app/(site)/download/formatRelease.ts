import type { MacRelease } from './latestMacRelease'

const REQUIREMENTS = 'Apple silicon, macOS 13 or later.'

const RELEASE_DAY = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
})

/**
 * Writes the line below a download button.
 * @param release - The newest release, or null when it is unknown.
 * @returns What the file is and which Mac can open it.
 * @example describeDownload(null) // => 'Apple silicon, macOS 13 or later.'
 */
export function describeDownload(release: MacRelease | null): string {
  if (!release) return REQUIREMENTS
  return `Version ${release.version}, ${formatFileSize(release.size)}. ${REQUIREMENTS}`
}

/** Writes a size as Finder does, with 1 MB as a million bytes. @example formatFileSize(126421549) // => '126 MB' */
export function formatFileSize(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`
}

/** Writes the day of a release. @example formatReleaseDay('2026-11-20T12:59:47.115Z') // => 'November 20, 2026' */
export function formatReleaseDay(releasedAt: string): string {
  return RELEASE_DAY.format(new Date(releasedAt))
}
