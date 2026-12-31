import { NextResponse } from 'next/server'

import { listSearchEntries } from '../_content/searchHelp'

/** The help only changes with a new version of the website, so the file is made once. */
export const dynamic = 'force-static'

/** Serves what the search of the help can find. The search loads it when a person opens it. */
export function GET(): NextResponse {
  return NextResponse.json(listSearchEntries())
}
