/** Names a line in a result, cut like a title that is too long for one row.
 * @example lineName('Fix the bike light') // => '“Fix the bike light”'
 */
export function lineName(title: string | null): string {
  if (!title) return 'The line'
  const letters = [...title]
  return letters.length > 40
    ? `“${letters.slice(0, 40).join('').trimEnd()}…”`
    : `“${title}”`
}
