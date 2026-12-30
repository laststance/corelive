/** How a part of a note looks; `null` parts keep the field's own look. */
export type MarkdownKind = 'heading' | 'bold' | 'code' | 'link'

/** One stretch of a note with one look. */
type MarkdownRun = Readonly<{ text: string; kind: MarkdownKind | null }>

/** Longer lines are not searched for bold, code and links, so a pasted one cannot slow typing down. */
const INLINE_LINE_LIMIT = 2000

const HEADING = /^ {0,3}#{1,6}[ \t]+\S/
/** Backticks after the first ones close them on the same line, so that is inline code and no fence. */
const FENCE_OPEN = /^ {0,3}(?:(`{3,})[^`]*$|(~{3,}))/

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
    '(?<link>\\[[^[\\]]+\\]\\([^()\\s]+\\)|https?://[!#-;=?-~]+)',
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
  /** The mark that closes the open code fence, such as three backticks. */
  let fence: string | null = null
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    if (fence !== null) {
      add({ text: line, kind: 'code' })
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]
      if (closing?.startsWith(fence)) fence = null
    } else {
      const match = FENCE_OPEN.exec(line)
      const opening = match?.[1] ?? match?.[2]
      if (opening) {
        fence = opening
        add({ text: line, kind: 'code' })
      } else if (HEADING.test(line)) add({ text: line, kind: 'heading' })
      else for (const run of inlineRuns(line)) add(run)
    }
    // A line break inside a code block belongs to it; any other one has no look.
    if (index < lines.length - 1)
      add({ text: '\n', kind: fence === null ? null : 'code' })
  }
  return runs.some((run) => run.kind !== null) ? runs : []
}
