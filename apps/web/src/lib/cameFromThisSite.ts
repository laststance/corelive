/**
 * Tells whether a page of this site was open in this tab before the wrong address; from anywhere else,
 * "Go back" would leave the site. {@link WrongAddress} offers that button with it.
 * @returns false on the server, and in a new tab.
 * @example cameFromThisSite() // => true after a press on a link of the start page
 */
export function cameFromThisSite(): boolean {
  if (typeof window === 'undefined' || window.history.length <= 1) return false
  // A press on a link of this site keeps the document, and then `referrer` still tells of the first page.
  const [opened] = performance.getEntriesByType('navigation')
  const openedAt = opened && readUrl(opened.name)
  if (openedAt && openedAt.pathname !== window.location.pathname) return true
  return readUrl(document.referrer)?.origin === window.location.origin
}

/** Reads an address, also in a browser without `URL.canParse`.
 * @example readUrl('') // => null
 */
function readUrl(address: string): URL | null {
  try {
    return new URL(address)
  } catch {
    return null
  }
}
