/** The longest finished task CoreLive accepts, in JavaScript string length. */
const TASK_LIMIT = 255
/** Longer addresses are shortened, so that the title keeps some room. */
const ADDRESS_LIMIT = 200

/** Parameters that only tell a site where the reader came from. */
const TRACKING_PARAMETER = /^(?:utm_.+|fbclid|gclid)$/

/**
 * Reads the address worth keeping from a page's URL.
 *
 * The popup shows it, and {@link finishedTask} puts it behind the title.
 * @param url - The tab's URL; missing for pages the extension may not see.
 * @returns
 * - Web page: the address without its `#` part and tracking parameters
 * - Address of more than 200 characters: the part before `?`, or an empty string when that is still longer
 * - Anything else, such as a Chrome page: null
 * @example pageAddress('https://a.dev/x?utm_source=mail&id=1#top') // => 'https://a.dev/x?id=1'
 */
export function pageAddress(url: string | undefined): string | null {
  const page = URL.parse(url ?? '')
  if (!page || !/^https?:$/.test(page.protocol)) return null
  page.hash = ''
  const tracking = [...page.searchParams.keys()].filter((name) =>
    TRACKING_PARAMETER.test(name),
  )
  // Only when needed: changing the parameters also rewrites how the others are encoded.
  for (const name of tracking) page.searchParams.delete(name)
  if (page.href.length <= ADDRESS_LIMIT) return page.href
  page.search = ''
  return page.href.length <= ADDRESS_LIMIT ? page.href : ''
}

/**
 * Says how much of a title that is too long for its address will be kept.
 *
 * The popup tells the reader before they add the page.
 * @param title - The title as the reader left it.
 * @param address - What {@link pageAddress} returned for the page.
 * @returns The number of characters {@link finishedTask} keeps before its `…`, or null when all of them fit.
 * @example keptTitleLength('How trees grow', 'https://a.dev/trees') // => null
 */
export function keptTitleLength(title: string, address: string): number | null {
  const room = titleRoom(address)
  return joinWords(title).length > room ? room - 1 : null
}

/** Counts the characters that the address leaves for the title.
 * @example titleRoom('https://a.dev') // => 241
 */
function titleRoom(address: string): number {
  return TASK_LIMIT - (address ? address.length + 1 : 0)
}

/** Brings a title into one line.
 * @example joinWords(' How\n trees ') // => 'How trees'
 */
function joinWords(title: string): string {
  return title.replace(/\s+/g, ' ').trim()
}

/**
 * Builds the finished task for a page: its title, then its address.
 * @param title - The title as the reader left it.
 * @param address - What {@link pageAddress} returned for the page.
 * @returns At most 255 characters; the title gives way so that the address stays whole. Empty when both are.
 * @example finishedTask('How trees grow', 'https://a.dev/trees') // => 'How trees grow https://a.dev/trees'
 */
export function finishedTask(title: string, address: string): string {
  const words = joinWords(title)
  const room = titleRoom(address)
  let shown = words
  if (words.length > room) {
    shown = ''
    // Whole characters only, so an emoji is never cut in half.
    for (const character of words) {
      if (shown.length + character.length + 1 > room) break
      shown += character
    }
    shown = `${shown.trimEnd()}…`
  }
  return [shown, address].filter(Boolean).join(' ')
}
