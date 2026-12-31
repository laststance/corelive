import { NextResponse } from 'next/server'

import { getLatestMacRelease } from '../latestMacRelease'
import { ALL_RELEASES_URL } from '../releasesUrl'

/**
 * Sends the browser to the newest DMG, or to the releases page when it is unknown.
 *
 * Every download button links here, so the address in a page, a message or a script stays the same
 * for all releases.
 * @returns A temporary redirect that no browser keeps.
 * @example fetch('/download/mac', { redirect: 'manual' })
 */
export async function GET(): Promise<NextResponse> {
  const release = await getLatestMacRelease(true)
  return NextResponse.redirect(release?.dmgUrl ?? ALL_RELEASES_URL, {
    status: 302,
    headers: { 'Cache-Control': 'no-store' },
  })
}
