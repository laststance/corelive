/** A part of a text, as a text field names its selection: `end` is the place behind the last character. */
export type TextRange = Readonly<{ start: number; end: number }>

/** What was selected in the text field when an edit came. */
export type TextEditRange = TextRange &
  Readonly<{
    /** Undo or Redo came while this was selected. Both change a place of their own, so a selected line can be untouched. */
    isHistory?: boolean
  }>

/** The one place that an edit changed: what stood from `start` to `end` is now what stands from `start` to `nextEnd`. */
type Splice = Readonly<{ start: number; end: number; nextEnd: number }>

type RowMap = (index: number) => number | null

/** Counts the equal characters at the start of two texts.
 * @example countEqualStart('Tea', 'Team') // => 3
 */
function countEqualStart(text: string, other: string): number {
  let count = 0
  while (count < text.length && text[count] === other[count]) count++
  return count
}

/** Counts the equal characters at the end of two texts.
 * @example countEqualEnd('Tea', 'Sea') // => 2
 */
function countEqualEnd(text: string, other: string): number {
  let count = 0
  while (
    count < text.length &&
    count < other.length &&
    text[text.length - count - 1] === other[other.length - count - 1]
  )
    count++
  return count
}

/** Checks that only the selected part changed, as with typing, pasting and cutting.
 * @returns Null when the edit was elsewhere, such as Backspace, which takes the letter before the caret.
 * @example findSelected('Tea', 'Team', { start: 3, end: 3 }) // => { start: 3, end: 3, nextEnd: 4 }
 */
function findSelected(
  previousText: string,
  nextText: string,
  { start, end }: TextRange,
): Splice | null {
  const nextEnd = nextText.length - previousText.length + end
  const isOnlyChange =
    start >= 0 &&
    start <= end &&
    end <= previousText.length &&
    nextEnd >= start &&
    previousText.slice(0, start) === nextText.slice(0, start) &&
    previousText.slice(end) === nextText.slice(nextEnd)
  return isOnlyChange ? { start, end, nextEnd } : null
}

/** Finds an edit that left the caret behind it: a letter that Backspace took, a cut that Redo repeated.
 * @returns Null when something behind the caret changed.
 * @example findBeforeCaret('Team', 'Tea', 3) // => { start: 3, end: 4, nextEnd: 3 }
 */
function findBeforeCaret(
  previousText: string,
  nextText: string,
  caret: number,
): Splice | null {
  const end = previousText.length - nextText.length + caret
  if (end < 0 || previousText.slice(end) !== nextText.slice(caret)) return null
  const start = countEqualStart(
    previousText.slice(0, end),
    nextText.slice(0, caret),
  )
  return { start, end, nextEnd: caret }
}

/** Finds an edit by its text alone. Of two equal lines, nobody can tell which one went away, so the part that
 * it returns has every place where the edit can have been.
 * @example findAnywhere('Tea\nTea\nB', 'Tea\nB') // => { start: 0, end: 8, nextEnd: 4 }
 */
function findAnywhere(previousText: string, nextText: string): Splice {
  const shorter = Math.min(previousText.length, nextText.length)
  const equalStart = countEqualStart(previousText, nextText)
  const equalEnd = countEqualEnd(previousText, nextText)
  const kept = Math.min(equalEnd, shorter - equalStart)
  return {
    start: Math.min(equalStart, shorter - equalEnd),
    end: previousText.length - kept,
    nextEnd: nextText.length - kept,
  }
}

/** Tells for each row of a text where it stands after an edit, in constant time for each one.
 * A row that the edit touched has no place. One whose line breaks are both there still is the same row.
 * @example mapRows('Old\nTea', 'Tea', { start: 0, end: 4, nextEnd: 0 })(1) // => 0
 */
function mapRows(
  previousText: string,
  nextText: string,
  { start, end, nextEnd }: Splice,
): RowMap {
  let offset = 0
  const rows = previousText.split('\n').map((line) => {
    const row = { start: offset, end: offset + line.length }
    offset = row.end + 1
    return row
  })
  const addedRows =
    nextText.slice(start, nextEnd).split('\n').length -
    previousText.slice(start, end).split('\n').length
  const startsRow = nextEnd === 0 || nextText[nextEnd - 1] === '\n'
  const endsRow = start === nextText.length || nextText[start] === '\n'
  return (index) => {
    const row = rows[index]
    if (!row) return null
    if (end < row.start || (end === row.start && startsRow))
      return index + addedRows
    if (start > row.end || (start === row.end && endsRow)) return index
    return null
  }
}

/**
 * Tells which row of a text is which one after an edit, so that a finished line keeps its record.
 *
 * {@link editDraftRows} calls it for each edit of the note. Each way to find the place is checked against both
 * texts, so a wrong hint leads to the next way and not to a wrong row.
 * @param range - What was selected before the edit.
 * @param after - What is selected after the edit. Undo and a drop select what they brought.
 * @returns A function from the old index of a row to the new one, or to null when the row is not there any more.
 * @example createLineRemapper('a\nb', 'new\na\nb', { start: 0, end: 0 })(1) // => 2
 */
export function createLineRemapper(
  previousText: string,
  nextText: string,
  range?: TextRange,
  after?: TextRange,
): RowMap {
  const selected = range && findSelected(previousText, nextText, range)
  if (selected) return mapRows(previousText, nextText, selected)
  if (!after || after.start === after.end)
    return mapRows(
      previousText,
      nextText,
      (after && findBeforeCaret(previousText, nextText, after.end)) ??
        findAnywhere(previousText, nextText),
    )
  // Undo of a drag keeps the length, and changes two places. Any other one brought its text back to one place.
  const replaced =
    previousText.length === nextText.length
      ? null
      : findSelected(nextText, previousText, after)
  if (replaced)
    return mapRows(previousText, nextText, {
      start: after.start,
      end: replaced.nextEnd,
      nextEnd: after.end,
    })
  // First the dragged text leaves one place, then it comes to the other one.
  const without = nextText.slice(0, after.start) + nextText.slice(after.end)
  const leave = createLineRemapper(previousText, without)
  const arrive = createLineRemapper(without, nextText, {
    start: after.start,
    end: after.start,
  })
  return (index) => {
    const between = leave(index)
    return between === null ? null : arrive(between)
  }
}
