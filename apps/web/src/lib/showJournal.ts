/** Element id of the journal card; journal links use it as their URL fragment. */
export const JOURNAL_ELEMENT_ID = 'journal'

/**
 * Scrolls the Home journal to the top of the window and moves keyboard focus to it.
 *
 * Sidebar links call it because the router does nothing when the URL already ends in `#journal`.
 * It does nothing on pages without a journal; the router opens Home there instead.
 * @example showJournal()
 */
export function showJournal(): void {
  const journal = document.getElementById(JOURNAL_ELEMENT_ID)
  journal?.scrollIntoView()
  journal?.focus({ preventScroll: true })
}
