export type TextEditRange = Readonly<{
  /** Inclusive character offset before the textarea edit. */
  start: number
  /** Exclusive character offset before the textarea edit. */
  end: number
}>

type ExactSplice = {
  range: TextEditRange
  inserted: string
  removed: string
  newlineDelta: number
}

/** Verifies the browser's captured selection against both strings once per edit.
 * @example const splice = exactSplice(previousText, nextText, selection)
 */
function exactSplice(
  previousText: string,
  nextText: string,
  range?: TextEditRange,
): ExactSplice | null {
  if (
    !range ||
    range.start < 0 ||
    range.start > range.end ||
    range.end > previousText.length
  )
    return null
  const length =
    nextText.length - (previousText.length - range.end + range.start)
  const end = range.start + length
  if (
    length < 0 ||
    previousText.slice(0, range.start) !== nextText.slice(0, range.start) ||
    previousText.slice(range.end) !== nextText.slice(end)
  )
    return null
  const inserted = nextText.slice(range.start, end)
  const removed = previousText.slice(range.start, range.end)
  return {
    range,
    inserted,
    removed,
    newlineDelta: inserted.split('\n').length - removed.split('\n').length,
  }
}

/** Maps one row in constant time after the shared edit's offsets have been computed.
 * @example mapExactRow(2, 10, 15, splice)
 */
function mapExactRow(
  index: number,
  start: number,
  end: number,
  splice: ExactSplice,
): number | null {
  // An edit that only touches the edge of a row can join it to another one. Who asks compares the text for that.
  if (splice.range.end <= start) return index + splice.newlineDelta
  if (splice.range.start >= end) return index
  return null
}

/** Builds a linear-time index for one textarea edit; each occurrence lookup is then constant time.
 * Both native draft identities and web Undo tracking use this exact splice/fallback policy.
 * @example const remap = createLineRemapper('a\nb', 'new\na\nb', { start: 0, end: 0 }); remap(1)
 */
export function createLineRemapper(
  previousText: string,
  nextText: string,
  range?: TextEditRange,
): (index: number) => number | null {
  if (previousText === nextText) return (index) => index
  const previous = previousText.split('\n')
  const next = nextText.split('\n')
  const splice = exactSplice(previousText, nextText, range)
  if (splice) {
    let offset = 0
    const starts = previous.map((line) => {
      const start = offset
      offset += line.length + 1
      return start
    })
    return (index) =>
      mapExactRow(
        index,
        starts[index] ?? previousText.length,
        (starts[index] ?? previousText.length) + (previous[index]?.length ?? 0),
        splice,
      )
  }
  const occurrences = new Map<string, number>()
  for (const line of next)
    occurrences.set(line, (occurrences.get(line) ?? 0) + 1)
  let prefix = 0
  while (
    prefix < previous.length &&
    prefix < next.length &&
    previous[prefix] === next[prefix]
  )
    prefix++
  let suffix = 0
  while (
    suffix < previous.length - prefix &&
    suffix < next.length - prefix &&
    previous[previous.length - suffix - 1] === next[next.length - suffix - 1]
  )
    suffix++
  return (index) => {
    const line = previous[index]
    if (line !== undefined && (occurrences.get(line) ?? 0) > 1) return null
    if (index < prefix) return index
    if (index < previous.length - suffix) return null
    return index + next.length - previous.length
  }
}

/** Finds what changed when nobody says it, as when the browser takes back a Return in the middle of a line.
 * Whole rows come first: two finished lines begin with the same mark, and one of them can be new.
 * @example findRange('Te\na', 'Tea') // => { start: 2, end: 3 }
 */
export function findRange(before: string, after: string): TextEditRange {
  const rows = before.split('\n')
  const next = after.split('\n')
  const most = Math.min(rows.length, next.length)
  let above = 0
  while (above < most && rows[above] === next[above]) above++
  let below = 0
  while (below < most - above && rows.at(-1 - below) === next.at(-1 - below))
    below++
  const old = rows.slice(above, rows.length - below)
  const changed = next.slice(above, next.length - below)
  const offset = rows
    .slice(0, above)
    .reduce((sum, row) => sum + row.length + 1, 0)
  // New rows below the last one begin with the line break behind it.
  if (old.length === 0) {
    const place = Math.min(offset, before.length)
    return { start: place, end: place }
  }
  const text = old.join('\n')
  if (changed.length === 0)
    return below === 0
      ? { start: offset - 1, end: before.length }
      : { start: offset, end: offset + text.length + 1 }
  const words = changed.join('\n')
  const shorter = Math.min(text.length, words.length)
  let start = 0
  while (start < shorter && text[start] === words[start]) start++
  let kept = 0
  while (kept < shorter - start && text.at(-1 - kept) === words.at(-1 - kept))
    kept++
  return { start: offset + start, end: offset + text.length - kept }
}
