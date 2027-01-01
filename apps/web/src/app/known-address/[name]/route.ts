import names from '../names.json'

/** Names that people type, each with the page that they mean. */
const PAGES: Readonly<Record<string, string>> = names

/**
 * Leads an address that is a name we know to its page.
 *
 * `next.config.js` sends such an address here when no page has it. The answer holds only a page from our own list, so
 * nothing of a foreign address travels along, and it is temporary, because the name can become a page one day.
 * @param params - The name as somebody typed it, with any capital letters.
 * @example GET('/known-address/SignUp') // => 307 with `Location: /sign-up`
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const page = PAGES[`/${(await params).name.toLowerCase()}`]
  return page === undefined
    ? new Response(null, { status: 404 })
    : new Response(null, { status: 307, headers: { Location: page } })
}
