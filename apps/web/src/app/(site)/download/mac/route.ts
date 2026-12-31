import { NextResponse } from 'next/server'

import { getLatestMacRelease } from '../latestMacRelease'
import { ALL_RELEASES_URL } from '../releasesUrl'

/**
 * Sends the browser to the newest DMG, or to the releases page when it is unknown.
 *
 * Every download button links here, so the address in a page, a message or a script stays the same
 * for all releases.
 * @param request - A browser asks for a page, a script does not. A script never gets the releases
 * page, because it would save that page as a DMG.
 * @returns A temporary redirect that no browser keeps, or 503 for a script while the newest file is
 * unknown.
 * @example fetch('/download/mac', { redirect: 'manual' })
 */
export async function GET(request: Request): Promise<NextResponse> {
  const release = await getLatestMacRelease(true)
  const isBrowser = request.headers.get('accept')?.includes('text/html')
  if (!release && !isBrowser) {
    return new NextResponse(
      `The newest file is unknown just now. All files: ${ALL_RELEASES_URL}\n`,
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
  return NextResponse.redirect(release?.dmgUrl ?? ALL_RELEASES_URL, {
    status: 302,
    headers: { 'Cache-Control': 'no-store' },
  })
}
