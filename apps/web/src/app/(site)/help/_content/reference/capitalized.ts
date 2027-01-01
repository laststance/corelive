/** Writes a word as a list of CoreLive shows it.
 * @example capitalized('blue') // => 'Blue'
 */
export const capitalized = (word: string): string =>
  `${word.charAt(0).toUpperCase()}${word.slice(1)}`
