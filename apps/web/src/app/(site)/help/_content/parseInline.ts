/** One piece of a text of the help. */
type Inline =
  | {
      kind: 'text' | 'name' | 'otherName' | 'message' | 'keys' | 'code'
      text: string
    }
  | { kind: 'link'; text: string; href: string }

/** Each mark of the small markup in `types.ts`, with the kind that it makes. */
const MARKS =
  /\*\*(?<name>[^*]+)\*\*|__(?<otherName>[^_]+)__|“(?<message>[^”]+)”|\[\[(?<keys>[^\]]+)\]\]|`(?<code>[^`]+)`|\[(?<link>[^\]]+)\]\((?<href>[^)\s]+)\)/gu

/**
 * Splits a text of the help into its pieces.
 *
 * The pages draw the pieces, the search reads their words, and `check-help.ts` checks the names,
 * the messages and the links in them. A mark that is not closed stays as plain text.
 * @param text - Text with the markup that `types.ts` describes.
 * @returns The pieces in their order, without empty ones.
 * @example parseInline('Press [[⌘S]] now.')
 * // => [{ kind: 'text', text: 'Press ' }, { kind: 'keys', text: '⌘S' }, { kind: 'text', text: ' now.' }]
 */
export function parseInline(text: string): Inline[] {
  const pieces: Inline[] = []
  let end = 0
  for (const match of text.matchAll(MARKS)) {
    if (match.index > end)
      pieces.push({ kind: 'text', text: text.slice(end, match.index) })
    end = match.index + match[0].length
    const { link, href, ...marks } = match.groups ?? {}
    if (link !== undefined && href !== undefined)
      pieces.push({ kind: 'link', text: link, href })
    for (const kind of [
      'name',
      'otherName',
      'message',
      'keys',
      'code',
    ] as const) {
      const marked = marks[kind]
      if (marked !== undefined) pieces.push({ kind, text: marked })
    }
  }
  if (end < text.length) pieces.push({ kind: 'text', text: text.slice(end) })
  return pieces
}

/** Reads a text without its marks, for the search and for descriptions of a page.
 * @example plainText('Press [[⌘S]].') // => 'Press ⌘S.'
 */
export function plainText(text: string): string {
  return parseInline(text)
    .map((piece) =>
      piece.kind === 'message'
        ? // The quotes belong to the text that people read.
          `“${piece.text}”`
        : piece.kind === 'keys'
          ? // The words that are printed on the keys, as the pages draw them.
            piece.text
              .replace(/\bEnter\b/, 'return')
              .replace(/\bSpace\b/, 'space')
          : piece.text,
    )
    .join('')
}
