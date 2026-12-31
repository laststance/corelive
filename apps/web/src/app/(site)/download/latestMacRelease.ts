import { z } from 'zod'

const RELEASES_URL = 'https://github.com/laststance/corelive/releases'

/** The updater file that every release carries; reading it needs no GitHub API request. */
const UPDATE_FILE_URL = `${RELEASES_URL}/latest/download/latest-mac.yml`

/** How long a page may show the previous release after a new one is published. */
const RELEASE_REVALIDATE_SECONDS = 300

/** How long a visitor waits for GitHub before the releases page takes over. */
const RELEASE_TIMEOUT_MS = 4000

/** The newest DMG, as the download page and the download address need it. */
export interface MacRelease {
  version: string
  dmgUrl: string
  /** Size of the DMG in bytes. */
  size: number
  /** The day of the release, as an ISO datetime. */
  releasedAt: string
}

const UpdateFileSchema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  dmgName: z.string().regex(/^CoreLive-[\d.]+-arm64\.dmg$/),
  size: z.coerce.number().int().positive(),
  releasedAt: z.iso.datetime(),
})

/**
 * Reads the newest release from the text of `latest-mac.yml`.
 *
 * electron-builder writes that file, so its few lines are read with patterns and then checked.
 * {@link getLatestMacRelease} calls it after every download of the file.
 * @param text - The whole file.
 * @returns The release, or null when the file has no DMG for Apple silicon or an unknown form.
 * @example parseUpdateFile(text)?.version // => '0.33.0'
 */
export function parseUpdateFile(text: string): MacRelease | null {
  const dmg = /url: (\S+\.dmg)\s+sha512: \S+\s+size: (\d+)/.exec(text)
  const parsed = UpdateFileSchema.safeParse({
    version: /^version: (\S+)/m.exec(text)?.[1],
    dmgName: dmg?.[1],
    size: dmg?.[2],
    releasedAt: /^releaseDate: '?([^'\s]+)/m.exec(text)?.[1],
  })
  if (!parsed.success) return null
  const { version, dmgName, size, releasedAt } = parsed.data
  return {
    version,
    size,
    releasedAt,
    dmgUrl: `${RELEASES_URL}/download/v${version}/${dmgName}`,
  }
}

/**
 * Finds the newest published release of CoreLive for Mac.
 *
 * The download page, the start page and `/download/mac` call it on the server. A release needs no
 * deployment of the website, because the answer is read again after a few minutes.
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

/** Where people choose a file themselves, and the way out when the newest release is unknown. */
export const ALL_RELEASES_URL = RELEASES_URL
