/** How a part of a note looks; `null` parts keep the field's own look. */
export type MarkdownKind = 'heading' | 'bold' | 'code' | 'link'

/** One stretch of a note with one look. */
type MarkdownRun = Readonly<{ text: string; kind: MarkdownKind | null }>

/** Longer lines are not searched for bold, code and links, so a pasted one cannot slow typing down. */
const INLINE_LINE_LIMIT = 2000

const HEADING = /^ {0,3}#{1,6}[ \t]+\S/
/** Backticks after the first ones close them on the same line, so that is inline code and no fence. */
const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*$|(~{3,}))/

/** The address of a link; it can hold pairs of parentheses, as many addresses of Wikipedia do. */
const ADDRESS = '(?:[^()\\s]|\\([^()\\s]*\\))+'
/** The text in quotes that a link can have behind its address. */
const TITLE = `(?:[ \\t]+(?:"[^"]*"|'[^']*'))?`
/**
 * The marks inside a line. The first one that is complete wins, from left to right.
 * A bare address ends at a space, a quote, `<`, `>` or the first character outside ASCII, because Japanese
 * text follows it without a space.
 * `__` inside a word, as in `a__b__c`, is part of a name and not bold. Bold ends at the next pair of
 * marks, so many open marks on one line are read once and not again for each of them.
 */
const INLINE = new RegExp(
  [
    '(?<code>(?<!`)(?<ticks>`+)(?!`).*?[^`]\\k<ticks>(?!`))',
    '(?<bold>\\*\\*(?=[^\\s*])(?:(?!\\*\\*).)*(?<![\\s*])\\*\\*|(?<!\\w)__(?=[^\\s_])(?:(?!__).)*(?<![\\s_])__(?!\\w))',
    `(?<link>\\[[^[\\]]+\\]\\(${ADDRESS}${TITLE}\\)|https?://[!#-;=?-~]+)`,
  ].join('|'),
  'g',
)

/**
 * Splits one ordinary line into runs.
 * @param line - The line without its line break.
 * @returns Runs whose texts join to the line.
 * @example inlineRuns('a **b**') // => [{ text: 'a ', kind: null }, { text: '**b**', kind: 'bold' }]
 */
function inlineRuns(line: string): MarkdownRun[] {
  if (line.length > INLINE_LINE_LIMIT) return [{ text: line, kind: null }]
  const runs: MarkdownRun[] = []
  let end = 0
  for (const match of line.matchAll(INLINE)) {
    if (match.index > end)
      runs.push({ text: line.slice(end, match.index), kind: null })
    runs.push({
      text: match[0],
      kind: match.groups?.code ? 'code' : match.groups?.bold ? 'bold' : 'link',
    })
    end = match.index + match[0].length
  }
  if (end < line.length) runs.push({ text: line.slice(end), kind: null })
  return runs
}

/**
 * Finds the code blocks of a note, line by line.
 *
 * {@link markdownRuns} colors them, and `FinishedLineStrikes` leaves them alone.
 * @param lines - The lines of the note.
 * @returns For each line whether it belongs to a block, the marks included, and whether the block goes on after it.
 * @example readCodeBlocks(['```', '- [x] Run', '```']).map(({ isCode }) => isCode) // => [true, true, true]
 */
export function readCodeBlocks(
  lines: string[],
): { isCode: boolean; isOpen: boolean }[] {
  /** The mark that closes the open block, such as three backticks. */
  let fence: string | null = null
  return lines.map((line) => {
    if (fence !== null) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]
      if (closing?.startsWith(fence)) fence = null
      return { isCode: true, isOpen: fence !== null }
    }
    const match = FENCE_OPEN.exec(line)
    fence = match?.[1] ?? match?.[2] ?? null
    return { isCode: fence !== null, isOpen: fence !== null }
  })
}

/**
 * Finds the Markdown in a note for {@link MarkdownHighlights}.
 *
 * It reads line by line, because a mark never reaches over a line break except a code fence.
 * Neighbors with the same look are one run. The runs repeat the whole note, also behind the last
 * styled part: letters that touch it can move it to the next line.
 * @param text - The whole note.
 * @returns
 * - Styled parts present: runs whose texts join to the note
 * - None: an empty list, so nothing is drawn
 * @example
 * markdownRuns('# Plan\nBuy milk') // => [{ text: '# Plan', kind: 'heading' }, { text: '\nBuy milk', kind: null }]
 */
export function markdownRuns(text: string): MarkdownRun[] {
  const runs: { text: string; kind: MarkdownKind | null }[] = []
  const add = (run: MarkdownRun): void => {
    const last = runs.at(-1)
    if (last?.kind === run.kind) last.text += run.text
    else runs.push({ ...run })
  }
  const lines = text.split('\n')
  const blocks = readCodeBlocks(lines)
  for (const [index, line] of lines.entries()) {
    if (blocks[index]!.isCode) add({ text: line, kind: 'code' })
    else if (HEADING.test(line)) add({ text: line, kind: 'heading' })
    else for (const run of inlineRuns(line)) add(run)
    // A line break inside a code block belongs to it; any other one has no look.
    if (index < lines.length - 1)
      add({ text: '\n', kind: blocks[index]!.isOpen ? 'code' : null })
  }
  return runs.some((run) => run.kind !== null) ? runs : []
}
