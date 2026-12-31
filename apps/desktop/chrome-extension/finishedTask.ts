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
 * - Web page: the address without its `#` part, a name and password, and tracking parameters
 * - Address of more than 200 characters: the part before `?`, or an empty string when that is still longer
 * - Anything else, such as a Chrome page: null
 * @example pageAddress('https://a.dev/x?utm_source=mail&id=1#top') // => 'https://a.dev/x?id=1'
 */
export function pageAddress(url: string | undefined): string | null {
  const page = URL.parse(url ?? '')
  if (!page || !/^https?:$/.test(page.protocol)) return null
  page.hash = ''
  // A name and a password in the address are the reader's secret, and nobody needs them in a task.
  page.username = ''
  page.password = ''
  const tracking = [...page.searchParams.keys()].filter((name) =>
    TRACKING_PARAMETER.test(name),
  )
  // Only when needed: changing the parameters also rewrites how the others are encoded.
  for (const name of tracking) page.searchParams.delete(name)
  if (page.href.length <= ADDRESS_LIMIT) return page.href
  page.search = ''
  return page.href.length <= ADDRESS_LIMIT ? page.href : ''
}

/** Splits text into what a reader calls characters, so an emoji is never cut in half. */
const characters = new Intl.Segmenter()

/** Brings a title into one line and keeps as much of it as fits beside the address.
 * @returns The title to add, and how many characters are left of one that was too long; null when it is whole.
 * @example fitTitle('How trees grow', 'https://a.dev/trees') // => { shown: 'How trees grow', keptLength: null }
 */
function fitTitle(
  title: string,
  address: string,
): { shown: string; keptLength: number | null } {
  const words = title.replace(/\s+/g, ' ').trim()
  const room = TASK_LIMIT - (address ? address.length + 1 : 0)
  if (words.length <= room) return { shown: words, keptLength: null }
  const kept: string[] = []
  let length = 0
  for (const { segment } of characters.segment(words)) {
    // One place is for the "…".
    if (length + segment.length + 1 > room) break
    kept.push(segment)
    length += segment.length
  }
  if (kept.at(-1) === ' ') kept.pop()
  return { shown: `${kept.join('')}…`, keptLength: kept.length }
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
  return fitTitle(title, address).keptLength
}

/**
 * Builds the finished task for a page: its title, then its address.
 * @param title - The title as the reader left it.
 * @param address - What {@link pageAddress} returned for the page.
 * @returns At most 255 characters; the title gives way so that the address stays whole. Empty when both are.
 * @example finishedTask('How trees grow', 'https://a.dev/trees') // => 'How trees grow https://a.dev/trees'
 */
export function finishedTask(title: string, address: string): string {
  return [fitTitle(title, address).shown, address].filter(Boolean).join(' ')
}
