import type { SearchEntry } from './searchHelp'

/** Results that stand together under one heading. */
interface SearchGroup {
  group: string
  entries: SearchEntry[]
}

/** More results would not be read; a longer word finds the right one faster. */
const RESULTS_IN_GROUP = 6

/** Which groups stand higher or lower than their words alone would put them. */
const GROUP_WEIGHT: Readonly<Record<string, number>> = {
  Questions: 2,
  'Tools for AI agents': 0.5,
}

/** Brings text into the form that is compared: small letters, and "cant" for "can't" and "can’t". */
const comparable = (text: string): string =>
  text.toLowerCase().replace(/['’]/g, '')

/** Splits what a person typed into words. @example wordsOf(' Always on top ') // => ['always', 'on', 'top'] */
export function wordsOf(query: string): string[] {
  return comparable(query).split(/\s+/).filter(Boolean)
}

/** Tells whether a text has a word that begins with what a person typed. */
const hasWord = (text: string, word: string): boolean =>
  comparable(text)
    .split(/[^\p{L}\p{N}⌘⌥⇧⌃]+/u)
    .some((part) => part.startsWith(word))

/** How well one word fits an entry; 0 means that the entry does not have it. */
function scoreOf(
  word: string,
  { title, detail, keys = '', words = '' }: SearchEntry,
): number {
  if (comparable(title) === word || comparable(keys) === word) return 100
  if (comparable(title).startsWith(word)) return 60
  if (hasWord(title, word)) return 40
  if (hasWord(words, word) || comparable(` ${words}`).includes(` ${word}`))
    return 15
  return hasWord(detail, word) ? 5 : 0
}

/**
 * Finds the entries that have every word a person typed.
 *
 * Questions stand above the other groups when both fit, because they explain more. Agent tools
 * stand below, because most people look for a setting with the same words.
 * @param entries - Everything that can be found.
 * @param query - What the person typed.
 * @returns Groups with the best fit first. A word in a title counts more than one in a text.
 * @example findHelp(entries, 'daily') // => [{ group: 'Questions', entries: […] }, …]
 */
export function findHelp(
  entries: readonly SearchEntry[],
  query: string,
): SearchGroup[] {
  const words = wordsOf(query)
  if (words.length === 0) return []
  const whole = comparable(query.trim())
  const found = entries
    .map((entry) => {
      const scores = words.map((word) => scoreOf(word, entry))
      const isWhole =
        words.length > 1 && comparable(entry.title).includes(whole)
      return {
        entry,
        score: scores.includes(0)
          ? 0
          : scores.reduce((sum, score) => sum + score, isWhole ? 50 : 0) *
            (GROUP_WEIGHT[entry.group] ?? 1),
      }
    })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)

  const groups = new Map<string, SearchEntry[]>()
  for (const { entry } of found) {
    const group = groups.get(entry.group) ?? []
    if (group.length < RESULTS_IN_GROUP) group.push(entry)
    groups.set(entry.group, group)
  }
  return [...groups].map(([group, members]) => ({ group, entries: members }))
}
