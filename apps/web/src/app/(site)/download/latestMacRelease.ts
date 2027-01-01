import { PHASE_PRODUCTION_BUILD } from 'next/constants'
import { z } from 'zod'

import { ALL_RELEASES_URL } from './releasesUrl'

/** The updater file that every release carries; reading it needs no GitHub API request. */
const UPDATE_FILE_URL = `${ALL_RELEASES_URL}/latest/download/latest-mac.yml`

/** How long a page keeps its answer. The first visitor after that still gets the kept page, and starts the new one. */
const RELEASE_REVALIDATE_SECONDS = 300

/** How long a visitor waits for GitHub before the releases page takes over. */
const RELEASE_TIMEOUT_MS = 4000

/** One file of a release. */
interface MacFile {
  name: string
  url: string
  /** Size in bytes. */
  size: number
}

/** The newest release, as the download page and the download address need it. */
export interface MacRelease {
  version: string
  /** For every browser that only saves the file: its window shows the app and the Applications folder. */
  dmg: MacFile
  /** For Safari, which unpacks it by itself, so that the app stands in the Downloads folder. */
  zip: MacFile
  /** The day of the release, as an ISO datetime. */
  releasedAt: string
}

const SizeSchema = z.coerce.number().int().positive()

const UpdateFileSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  dmgName: z.string().regex(/^CoreLive-[\d.]+-arm64\.dmg$/),
  dmgSize: SizeSchema,
  zipName: z
    .string()
    .regex(/^CoreLive-[\d.]+-arm64-mac\.zip$/)
    .optional()
    .catch(undefined),
  zipSize: SizeSchema.optional().catch(undefined),
  releasedAt: z.iso.datetime(),
})

/**
 * Reads the newest release from the text of `latest-mac.yml`.
 *
 * electron-builder writes that file, so its few lines are read with patterns and then checked.
 * {@link getLatestMacRelease} calls it after every download of the file.
 * @param text - The whole file.
 * @returns The release, or null when the disk image for Apple silicon is missing or the form is unknown.
 * @example parseUpdateFile(text)?.version // => '0.33.0'
 */
function parseUpdateFile(text: string): MacRelease | null {
  const dmg = /url: (\S+\.dmg)\s+sha512: \S+\s+size: (\d+)/.exec(text)
  const zip = /url: (\S+\.zip)\s+sha512: \S+\s+size: (\d+)/.exec(text)
  const parsed = UpdateFileSchema.safeParse({
    version: /^version: (\S+)/m.exec(text)?.[1],
    dmgName: dmg?.[1],
    dmgSize: dmg?.[2],
    zipName: zip?.[1],
    zipSize: zip?.[2],
    releasedAt: /^releaseDate: '?([^'\s]+)/m.exec(text)?.[1],
  })
  if (!parsed.success) return null
  const { version, dmgName, dmgSize, zipName, zipSize, releasedAt } =
    parsed.data
  // eslint-disable-next-line no-restricted-syntax -- an address, not a text
  const folder = `${ALL_RELEASES_URL}/download/v${version}`
  const dmgFile = { name: dmgName, url: `${folder}/${dmgName}`, size: dmgSize }
  return {
    version,
    releasedAt,
    dmg: dmgFile,
    // Safari can use the disk image as well, with a few more clicks.
    zip:
      zipName && zipSize
        ? { name: zipName, url: `${folder}/${zipName}`, size: zipSize }
        : dmgFile,
  }
}

/**
 * Finds the newest published release of CoreLive for Mac.
 *
 * `/download/mac` calls it for every download, and {@link getReleaseForPage} for the pages. A
 * release needs no deployment of the website, because the answer is read again after a few minutes.
 * @param isFresh - Whether to ask GitHub every time. The kept answer is fast, but after it expires
 * the next visitor still gets the old one, and a download has to be the newest file.
 * @returns The release, or null when GitHub does not answer or answers with something else.
 * @example const release = await getLatestMacRelease()
 */
export async function getLatestMacRelease(
  isFresh = false,
): Promise<MacRelease | null> {
  try {
    const response = await fetch(UPDATE_FILE_URL, {
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
      ...(isFresh
        ? { cache: 'no-store' }
        : { next: { revalidate: RELEASE_REVALIDATE_SECONDS } }),
    })
    return response.ok ? parseUpdateFile(await response.text()) : null
  } catch {
    // No network, or no answer in time: every caller has the releases page as its way out.
    return null
  }
}

/**
 * Finds the newest release for a page that Next.js keeps and refreshes.
 *
 * The start page and the download page call it. When GitHub fails during a refresh, the error makes
 * Next.js keep the last page, which still names a version. A build has no earlier page, so there the
 * page is made without a version, and the next refresh adds it.
 * @returns The release, or null during a build or in development when it cannot be read.
 * @throws When a running website cannot read the release.
 * @example const release = await getReleaseForPage()
 */
export async function getReleaseForPage(): Promise<MacRelease | null> {
  const release = await getLatestMacRelease()
  const hasEarlierPage =
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD
  if (release === null && hasEarlierPage)
    throw new Error('GitHub did not give the newest release of CoreLive')
  return release
}
