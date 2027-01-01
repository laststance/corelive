import { withStage } from '@corelive/desktop-contract/release-stage'

import type { MacRelease } from './latestMacRelease'

const RELEASE_DAY = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
})

/**
 * Writes which file a download button gives.
 * @param release - The newest release, or null when it is unknown.
 * @param file - The file that this browser gets.
 * @returns Version and size, or null when there is nothing true to say.
 * @example describeDownload(release, 'dmg') // => 'Version 0.33.0 Alpha, 128 MB'
 */
export function describeDownload(
  release: MacRelease | null,
  file: 'dmg' | 'zip',
): string | null {
  return release
    ? `Version ${withStage(release.version)}, ${formatFileSize(release[file].size)}`
    : null
}

/** Writes a size as Finder does, with 1 MB as a million bytes. @example formatFileSize(126421549) // => '126 MB' */
export function formatFileSize(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`
}

/** Writes the day of a release. @example formatReleaseDay('2026-11-20T12:59:47.115Z') // => 'November 20, 2026' */
export function formatReleaseDay(releasedAt: string): string {
  return RELEASE_DAY.format(new Date(releasedAt))
}
