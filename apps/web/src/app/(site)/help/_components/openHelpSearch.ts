/** The event that {@link openHelpSearch} sends to the search of the page. */
export const OPEN_SEARCH_EVENT = 'corelive-help-search'

/**
 * Opens the search of the page with a word in it.
 *
 * The filter of a reference page calls it when no row fits. `HelpSearch` listens, because it is in
 * another part of the page, beside the text.
 * @example openHelpSearch('font')
 */
export function openHelpSearch(query: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT, { detail: query }))
}
