import type { SearchEntry } from './searchHelp'

/** Results that stand together under one heading. */
interface SearchGroup {
  group: string
  entries: SearchEntry[]
}

/** What {@link findHelp} found. */
export interface SearchResult {
  groups: SearchGroup[]
  /** No entry has all of the words, so these only have some of them, or words that look alike. */
  isClose: boolean
  /** How many entries fit, also those that are not among the groups. */
  total: number
  /** The words that say something about the subject, to be marked in the results. */
  words: string[]
}

/** More results would not be read; a longer word finds the right one faster. */
const RESULTS_IN_GROUP = 6
/** The same for results that only have some of the words. */
const CLOSE_RESULTS_IN_GROUP = 3

/** The group of the articles. */
const QUESTIONS = 'Questions'

/** Which groups stand higher or lower than their words alone would put them. */
const GROUP_WEIGHT: Readonly<Record<string, number>> = {
  // They explain more than a row of a list.
  [QUESTIONS]: 2.5,
  // Most people look for a setting with the same words.
  'Tools for AI agents': 0.5,
}

/** An article with this score has one of the words in its title or among its first search words. */
const NEAR_ARTICLE_SCORE = 30

/** Words of a question that say nothing about its subject. They help to sort, and nothing has to have them. */
const SMALL_WORDS = new Set(
  'a an and are can cant did do does for from get have how i if in is it its me my not of or the there this to use what when where which why will with you your'.split(
    ' ',
  ),
)

/** What people write for the signs on the keys of a Mac. A `+` or `-` behind it only joins it to the next key. */
const KEY_NAMES: readonly [RegExp, string][] = [
  [/\b(command|cmd)\b\s*(?:[+-]\s*(?=\S))?/g, '⌘'],
  [/\b(option|opt|alt)\b\s*(?:[+-]\s*(?=\S))?/g, '⌥'],
  [/\bshift\b\s*(?:[+-]\s*(?=\S))?/g, '⇧'],
  [/\b(control|ctrl)\b\s*(?:[+-]\s*(?=\S))?/g, '⌃'],
]

/** The order in which a Mac writes the signs. */
const SIGN_ORDER = '⌃⌥⇧⌘'

/**
 * Brings text into the form that is compared: small letters, "cant" for "can’t", "⌘enter" for
 * "⌘ Enter" and for "⌘ return", and the signs in the order of a Mac.
 */
const comparable = (text: string): string =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    // The sign that CoreLive writes in front of a finished line.
    .replace(/(?:-\s*)?\[x?\s*\]/g, ' checkmark ')
    // In "⌘+⇧+S" the plus only joins the keys. In "⌘+" it is the key.
    .replace(/([⌘⌥⇧⌃])\s*\+\s*(?=\S)/g, '$1')
    .replace(/([⌘⌥⇧⌃])\s+/g, '$1')
    .replace(/([⌘⌥⇧⌃])return\b/g, '$1enter')
    .replace(/[⌘⌥⇧⌃]{2,}/g, (signs) =>
      [...signs]
        .sort(
          (left, right) => SIGN_ORDER.indexOf(left) - SIGN_ORDER.indexOf(right),
        )
        .join(''),
    )

/**
 * The ways to read what a person typed: as it is, and with signs for the names of keys.
 *
 * The search and the filter of the reference pages use it.
 * @returns The second one is there only when a name of a key is in it.
 * @example spellingsOf('cmd z') // => ['cmd z', '⌘z']
 */
export function spellingsOf(query: string): string[] {
  const typed = query.toLowerCase()
  const withSigns = KEY_NAMES.reduce(
    (text, [name, sign]) => text.replace(name, sign),
    typed,
  )
  return withSigns === typed ? [typed] : [typed, withSigns]
}

/** Splits a text into the words that are compared.
 * @example wordsOf(' Always on top? ') // => ['always', 'on', 'top']
 */
export function wordsOf(text: string): string[] {
  return comparable(text)
    .split(/[^\p{L}\p{N}⌘⌥⇧⌃←→↑↓,/+_-]+/u)
    .map((word) => word.replace(/^[,/+_-]+|(?<![⌘⌥⇧⌃])[,/+_-]+$/g, ''))
    .filter(Boolean)
}

/** Tells whether two words are the same except for one letter: a wrong, a missing, an extra or two swapped ones. */
export function isAlmost(word: string, typed: string): boolean {
  if (Math.abs(word.length - typed.length) > 1) return false
  let start = 0
  while (start < word.length && word[start] === typed[start]) start += 1
  const left = word.slice(start)
  const right = typed.slice(start)
  return (
    left.slice(1) === right.slice(1) ||
    left.slice(1) === right ||
    left === right.slice(1) ||
    (left[0] === right[1] &&
      left[1] === right[0] &&
      left.slice(2) === right.slice(2))
  )
}

/** Short words have too many neighbors for a guess. */
export const LETTERS_FOR_A_GUESS = 5

/** How well a word fits that is the same except for one letter. A page with the word itself is always better. */
const GUESS = 0.1
/** The best score that a guess can have. */
const BEST_GUESS_SCORE = 50 * GUESS

/** How well a typed word fits one word of the help, from 0 to 1. */
function fitOf(word: string, typed: string): number {
  if (word === typed) return 1
  if (word.startsWith(typed)) return 0.8
  // "fonts" finds "font".
  if (word.length > 2 && `${word}s` === typed) return 0.8
  return typed.length >= LETTERS_FOR_A_GUESS && isAlmost(word, typed)
    ? GUESS
    : 0
}

/** An entry with its words, split once and not for every letter that a person types. */
interface Prepared {
  entry: SearchEntry
  title: string
  /** Phrases such as "sign in", where the small word is what counts. */
  phrases: string[]
  keys: string
  titleWords: string[]
  otherWords: string[]
  detailWords: string[]
  moreWords: string[]
}

const prepared = new WeakMap<SearchEntry, Prepared>()

function prepare(entry: SearchEntry): Prepared {
  const known = prepared.get(entry)
  if (known) return known
  const { title, detail, keys = '', words = '', more = '' } = entry
  const made: Prepared = {
    entry,
    title: comparable(title),
    phrases: words
      .split(',')
      .slice(0, -1)
      .map((phrase) => comparable(phrase.trim())),
    keys: comparable(keys),
    titleWords: wordsOf(title),
    otherWords: wordsOf(words),
    detailWords: wordsOf(detail),
    moreWords: wordsOf(more),
  }
  prepared.set(entry, made)
  return made
}

/**
 * How well a typed word fits an entry; 0 means that the entry does not have it.
 * @param isDeep - Looks into all sentences of the page too.
 */
function scoreOf(typed: string, entry: Prepared, isDeep: boolean): number {
  if (entry.title === typed || entry.keys === typed) return 100
  const best = (words: string[]): number =>
    Math.max(0, ...words.map((word) => fitOf(word, typed)))
  // The list of other words begins with the best one, so a later one counts a little less.
  const other = Math.max(
    0,
    ...entry.otherWords.map(
      (word, index) => fitOf(word, typed) * Math.max(45 - index / 2, 30),
    ),
  )
  return Math.max(
    best(entry.titleWords) * 50,
    other,
    best(entry.detailWords) * 8,
    isDeep ? best(entry.moreWords) * 7 : 0,
  )
}

/**
 * Finds entries for one spelling of what a person typed.
 *
 * Titles, first lines and search words come first. Only when no entry has every word there, the
 * sentences of the pages count too: a page that only mentions a word would push the right one down.
 */
function findBy(entries: readonly SearchEntry[], query: string): SearchResult {
  const found = findAt(entries, query, false)
  if (found.total > 0 && !found.isClose) return found
  const deep = findAt(entries, query, true)
  return deep.total > 0 && !deep.isClose ? deep : found.total > 0 ? found : deep
}

function findAt(
  entries: readonly SearchEntry[],
  query: string,
  isDeep: boolean,
): SearchResult {
  const typed = wordsOf(query)
  const subject = typed.filter((word) => !SMALL_WORDS.has(word))
  // "how do I" alone is no subject, so every word counts then.
  const needed = subject.length > 0 ? subject : typed
  if (needed.length === 0)
    return { groups: [], isClose: false, total: 0, words: [] }
  const whole = comparable(query.trim())
  const scored = entries.map((entry) => {
    const ready = prepare(entry)
    const scores = needed.map((word) => scoreOf(word, ready, isDeep))
    // Only these small words tell two questions apart, such as "where are my notes".
    const small = typed.filter(
      (word) =>
        /^(my|when|where|why)$/.test(word) && ready.titleWords.includes(word),
    ).length
    // "sign in" and "sign out" have the same subject, and only the whole phrase tells them apart.
    const isWhole =
      typed.length > 1 &&
      (ready.title.includes(whole) || ready.phrases.includes(whole))
    return {
      entry,
      scores,
      // A guess is worth less than a word that is there, and more than none.
      found: scores.reduce(
        (sum, score) =>
          sum + (score > BEST_GUESS_SCORE ? 1 : score > 0 ? 0.5 : 0),
        0,
      ),
      score:
        (scores.reduce((sum, score) => sum + score, isWhole ? 50 : 0) +
          small * 6) *
        (GROUP_WEIGHT[entry.group] ?? 1),
    }
  })
  const most = Math.max(...scored.map(({ found }) => found))
  const isClose = most < needed.length
  const results = scored
    .filter(({ found }) => found > 0 && found === most)
    .sort((left, right) => right.score - left.score)
  // "how to add a subcategory" finds a button with both words. The article that explains it has only
  // one of them, and it says more than the button.
  const articles = scored.filter(({ entry }) => entry.group === QUESTIONS)
  // A word that few articles have says more about the subject than "add" does.
  const articlesWith = needed.map(
    (_, index) =>
      articles.filter(({ scores }) => scores[index]! > BEST_GUESS_SCORE).length,
  )
  const nearArticles = results.some(({ entry }) => entry.group === QUESTIONS)
    ? []
    : articles
        .map(({ entry, found, scores }) => ({
          entry,
          found,
          score: scores.reduce(
            (sum, score, index) =>
              sum +
              (articlesWith[index]! > 0 ? score / articlesWith[index]! : 0),
            0,
          ),
          strongest: Math.max(...scores),
        }))
        .filter(
          ({ found, strongest }) =>
            found >= needed.length / 2 && strongest >= NEAR_ARTICLE_SCORE,
        )
        .sort((left, right) => right.score - left.score)
        .slice(0, 1)

  const groups = new Map<string, SearchEntry[]>()
  for (const { entry } of [...nearArticles, ...results]) {
    const group = groups.get(entry.group) ?? []
    if (group.length < (isClose ? CLOSE_RESULTS_IN_GROUP : RESULTS_IN_GROUP))
      group.push(entry)
    groups.set(entry.group, group)
  }
  return {
    groups: [...groups].map(([group, members]) => ({
      group,
      entries: members,
    })),
    isClose: results.length > 0 && isClose,
    total: nearArticles.length + results.length,
    words: needed,
  }
}

/**
 * Finds the entries for what a person typed: words, a whole question, or keys such as "cmd z".
 *
 * An entry needs every word that says something about the subject. When none has them all, the ones
 * with the most words come back, and `isClose` says so.
 * @param entries - Everything that can be found.
 * @param query - What the person typed.
 * @returns Groups with the best fit first. A word in a title counts more than one in a text.
 * @example findHelp(entries, 'how do I delete a category').groups[0]?.group // => 'Questions'
 */
export function findHelp(
  entries: readonly SearchEntry[],
  query: string,
): SearchResult {
  const [, withSigns] = spellingsOf(query)
  if (withSigns !== undefined) {
    const byKey = findBy(entries, withSigns)
    // "command" is also a word of its own.
    if (byKey.groups.length > 0 && !byKey.isClose) return byKey
  }
  return findBy(entries, query)
}

/** Counts how many of the words are in a text. A guess does not count. */
const countWords = (text: string, words: readonly string[]): number => {
  const inText = wordsOf(text)
  return words.filter((word) =>
    inText.some((each) => fitOf(each, word) > GUESS),
  ).length
}

/**
 * Finds where a result leads to: the part of an article that is about the words, or its beginning.
 *
 * "Delete a category" is the third part of an article about sorting lines, and nobody looks for it there.
 * @param entry - The result.
 * @param words - What {@link findHelp} looked for.
 * @returns The address of the page when its title and first line fit as well as each part.
 * @example addressFor(categories, ['delete', 'category']) // => '/help/categories#delete-a-category'
 */
export function addressFor(
  { href, title, detail, more = '', parts = [] }: SearchEntry,
  words: readonly string[],
): string {
  const lines = more.split('\n')
  const textOf = (from: number, to?: number): string =>
    lines.slice(from, to).join(' ')
  // The steps come before the parts, and a person who looks for them should not skip a warning there.
  const known = countWords(
    `${title} ${detail} ${textOf(0, parts[0]?.[1])}`,
    words,
  )
  const fitting = parts
    .map(([id, first], index) => ({
      id,
      count: countWords(textOf(first, parts[index + 1]?.[1]), words),
      inTitle: countWords(lines[first] ?? '', words),
    }))
    // A part with only some of the words can be about something else.
    .filter(({ count }) => count > known && count === words.length)
  const most = Math.max(...fitting.map(({ inTitle }) => inTitle))
  // Of several parts with the words, the one that has them in its title is about them. Two such parts,
  // as "Connected" and "Not connected", are for the person to choose from.
  const [best, other] = fitting.filter(({ inTitle }) => inTitle === most)
  return best && !other ? `${href}#${best.id}` : href
}

/**
 * Finds the sentence of a result that has the words, when neither its title nor its first line has them.
 *
 * The search shows it below the title, so that a person sees why the page is among the results.
 * @param entry - The result.
 * @param words - What {@link findHelp} looked for.
 * @returns The usual line below the title when nothing else fits better.
 * @example reasonFor(entry, ['midnight']) // => 'The lines come at midnight, at the end of the note.'
 */
export function reasonFor(
  { title, detail, more = '' }: SearchEntry,
  words: readonly string[],
): string {
  const known = countWords(`${title} ${detail}`, words)
  const best = more
    .split(/\n|(?<=[.?!]) (?=[A-Z])/)
    .map((sentence) => ({ sentence, count: countWords(sentence, words) }))
    .reduce((left, right) => (right.count > left.count ? right : left), {
      sentence: detail,
      count: known,
    })
  return best.sentence
}
