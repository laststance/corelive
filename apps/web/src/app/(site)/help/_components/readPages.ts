const READ_PAGES_KEY = 'corelive-help-read'

/** How many pages the search offers again. */
const READ_PAGES_MAX = 3

/**
 * Lists the pages of the help that a person opened in this tab, the newest first.
 *
 * {@link HelpSearch} offers them before a person types. Nothing leaves the browser, and the list is
 * gone with the tab.
 * @returns Paths; none when the browser keeps nothing.
 * @example readPages() // => ['/help/undo', '/help/reference/keys']
 */
export function readPages(): string[] {
  try {
    const kept: unknown = JSON.parse(
      sessionStorage.getItem(READ_PAGES_KEY) ?? '[]',
    )
    return Array.isArray(kept)
      ? kept.filter((path) => typeof path === 'string')
      : []
  } catch {
    return []
  }
}

/**
 * Puts a page at the start of the list of {@link readPages}.
 *
 * {@link HelpSearch} calls it on every page of the help. The open page is in the list too, and the
 * search leaves it out.
 * @param path - The address of the page, without a row.
 * @example keepReadPage('/help/undo')
 */
export function keepReadPage(path: string): void {
  const others = readPages().filter((each) => each !== path)
  try {
    sessionStorage.setItem(
      READ_PAGES_KEY,
      // One more than the search shows, because it leaves out the open page.
      JSON.stringify([path, ...others].slice(0, READ_PAGES_MAX + 1)),
    )
  } catch {
    // Without a storage, the search only has its usual questions.
  }
}
