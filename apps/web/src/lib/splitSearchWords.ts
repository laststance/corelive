/**
 * Splits what was typed into the search of the journal into its words. A line is found when it has all of them, in
 * any order.
 *
 * `completed.journal` finds the lines with it, and the Dashboard marks the same words in them.
 * @example splitSearchWords('prod  drizzle') // => ['prod', 'drizzle']
 */
export function splitSearchWords(search: string): string[] {
  return search.split(/\s+/).filter(Boolean)
}
