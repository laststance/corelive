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

/** Element id of the journal's search field. */
export const JOURNAL_SEARCH_ELEMENT_ID = 'journal-search'

/**
 * Scrolls to the journal and puts the caret into its search field, with the old search selected.
 * The Search button in the page header and the `/` key call it.
 * @example focusJournalSearch()
 */
export function focusJournalSearch(): void {
  document.getElementById(JOURNAL_ELEMENT_ID)?.scrollIntoView()
  const field = document.getElementById(JOURNAL_SEARCH_ELEMENT_ID)
  field?.focus({ preventScroll: true })
  if (field instanceof HTMLInputElement) field.select()
}
