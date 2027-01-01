import { isAlmost, LETTERS_FOR_A_GUESS, wordsOf } from './findHelp'

/** Writes `%20` as the space that it is. An address that no browser can read stays as it is. */
function readAddress(address: string): string {
  try {
    return decodeURIComponent(address)
  } catch {
    return address
  }
}

/** Somebody can paste a whole page into the address bar, and each word is compared with the whole help. */
const WORDS_OF_AN_ADDRESS = 8

/** Takes the first words out of an address, without the part that all pages of the help have.
 * @example readWords('/help/undo-a-line') // => ['undo', 'a', 'line']
 */
export const readWords = (pathname: string): string[] =>
  wordsOf(
    readAddress(pathname)
      .replace(/^\/help(\/reference)?\b/, '')
      .replace(/[/-]/g, ' '),
  ).slice(0, WORDS_OF_AN_ADDRESS)

/** Tells whether a typed word means a word of an address. "nothing" is no longer form of "not". */
const isMeant = (word: string, typed: string): boolean =>
  (word.length > 3 && typed.startsWith(word)) ||
  word === typed ||
  // "a" is the beginning of too many words.
  (typed.length > 2 && word.startsWith(typed)) ||
  (typed.length >= LETTERS_FOR_A_GUESS && isAlmost(word, typed))

/**
 * Finds the page whose address has the most in common with the typed words.
 *
 * A word that many addresses have, such as "line", says little, so it counts less than a rare one.
 * @param wrong - The words of the address that is not there.
 * @param pages - All pages of the help with their addresses.
 * @returns The closest page, or undefined when less than half of the words fit.
 * @example findClosest(['undo', 'a', 'line'], pages)?.href // => '/help/undo'
 */
export function findClosest(
  wrong: readonly string[],
  pages: readonly { href: string; title: string }[],
): { href: string; title: string } | undefined {
  const addresses = pages.map((page) => ({
    ...page,
    words: page.href.split('/').at(-1)!.split('-'),
  }))
  const weigh = (words: readonly string[]): number =>
    words.reduce((sum, word) => {
      const shared = addresses.filter((page) =>
        page.words.some((other) => isMeant(other, word)),
      ).length
      return sum + 1 / Math.max(1, shared)
    }, 0)
  const [closest] = addresses
    .map((page) => {
      const known = page.words.filter((word) =>
        wrong.some((typed) => isMeant(word, typed)),
      )
      return {
        ...page,
        share: weigh(known) / Math.max(weigh(page.words), weigh(wrong)),
      }
    })
    // Less than half is no reason to think of a page. One of two rare words is, as in `/help/reference/setings`.
    .filter(({ share }) => share >= 0.5)
    .sort((left, right) => right.share - left.share)
  return closest
}
