import type { SearchEntry } from '../_content/searchHelp'

/**
 * Loads what the search of the help can find.
 *
 * `HelpSearch` calls it when it opens, and {@link useHasResults} on a wrong address. The browser keeps the file, so
 * the second one asks for nothing new.
 * @throws When the file does not come, for example without a connection.
 * @example const entries = await loadSearchEntries()
 */
export async function loadSearchEntries(): Promise<SearchEntry[]> {
  const answer = await fetch('/help/search.json')
  if (!answer.ok) throw new Error(`The search data has status ${answer.status}`)
  return (await answer.json()) as SearchEntry[]
}
