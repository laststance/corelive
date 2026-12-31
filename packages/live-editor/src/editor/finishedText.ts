import {
  markPlainLineCompleted,
  normalizeCompletedTitle,
  parseCheckboxLine,
  setCheckboxStateAtLine,
} from './liveEditorUtils'

/** Gives a row the look of a finished line; the main process writes it into the note.
 * @example checkedText('Write release notes')
 */
export function checkedText(raw: string): string {
  const parsed = parseCheckboxLine(raw, 0)
  if (parsed) return setCheckboxStateAtLine(raw, 0, true)
  return markPlainLineCompleted(raw, 0)?.text ?? raw
}

/** Finishes a row that somebody changed while its line was being finished. Only the spaces that the line had go away,
 * as in every finish; the ones that were typed since stay.
 * @param raw - The line as it was finished.
 * @param row - What the row says now.
 * @example checkedLater('Tea', ' Teas') // => '- [x]  Teas'
 */
export function checkedLater(raw: string, row: string): string {
  const hasBox = parseCheckboxLine(row, 0) !== null
  const old = outerSpaces(raw)
  let words = hasBox ? row.replace('- [ ] ', '- [x] ') : row
  if (old.after !== '' && words.endsWith(old.after))
    words = words.slice(0, -old.after.length)
  if (hasBox) return words
  if (old.before !== '' && words.startsWith(old.before))
    words = words.slice(old.before.length)
  return `- [x] ${words}`
}

/** Gives the text that a finished row had before it was finished, with the words it has now.
 * Finishing a line takes the spaces around its words away. They are only in the raw text, so they come back from
 * there, except where the writer has typed new ones. Asking again with the result changes nothing.
 * @param raw - What was written when the line was finished.
 * @param title - The name of its record, which tells a box from words that only look like one.
 * @example openedText('- [x] Pay the rent', '  Pay teh rent') // => '  Pay the rent'
 * @example openedText('- [x] Pay the rent', '- [ ] Pay teh rent') // => '- [ ] Pay the rent'
 */
export function openedText(
  row: string,
  raw: string,
  title: string | null = null,
): string {
  const isWithoutBox = isPlain(raw, title)
  // A box that is only words has no mark to compare.
  const isAsWritten = isWithoutBox === !parseCheckboxLine(raw, 0)
  if (isAsWritten && row === checkedText(raw)) return raw
  const markStart = row.indexOf('- [x] ')
  const indent = row.slice(0, markStart)
  const written = outerSpaces(row.slice(markStart + '- [x] '.length))
  const checkbox = parseCheckboxLine(raw, 0)
  const isSameWords = !isBox(raw, title) && written.words === raw.trim()
  if (!checkbox || isWithoutBox || isSameWords) {
    const old = outerSpaces(raw)
    return (
      (indent + written.before || old.before) +
      written.words +
      (written.after || old.after)
    )
  }
  // A line that was typed with its mark opens without it, as any other one. Its indentation stays when it is finished.
  const old = outerSpaces(
    raw.slice(checkbox.leadingWhitespace.length + '- [ ] '.length),
  )
  return `${indent}- [ ] ${written.before || old.before}${written.words}${written.after || old.after}`
}

/** Gives the text of a finished line its corrected words, for its record.
 * Spaces that the writer typed around them stay in the note alone, so that deleting them there is enough.
 * @param row - The finished row of the note.
 * @param raw - What was written when the line was finished.
 * @param title - The name of its record until now.
 * @example correctedText('- [x]  Pay the rent', 'Pay teh rent') // => 'Pay the rent'
 */
export function correctedText(
  row: string,
  raw: string,
  title: string | null = null,
): string {
  const words = parseCheckboxLine(row, 0)?.title
  const box = isPlain(raw, title) ? null : parseCheckboxLine(raw, 0)
  const indent = box?.leadingWhitespace ?? ''
  return words === undefined
    ? raw
    : openedText(`${indent}- [x] ${words}`, raw, title)
}

/** Tells whether a finished row still has the words that its record was made of or corrected to.
 * @param title - The name of the record.
 * @example hasWordsOf('- [x] Pay the rent', 'Pay teh rent', 'Pay teh rent') // => false
 */
export function hasWordsOf(
  row: string,
  raw: string,
  title: string | null = null,
): boolean {
  const words = parseCheckboxLine(row, 0)?.title
  const box = isPlain(raw, title) ? null : parseCheckboxLine(raw, 0)
  if (words === (box?.title ?? raw.trim())) return true
  // Under a name from CoreLive Dashboard, nobody knows whether the box belongs to the words.
  return !isBox(raw, title) && words === raw.trim()
}

/** Tells whether a line was written without a box. A correction can make its words look like one.
 * @example isPlain('- [ ] Milk', '- [ ] Milk') // => true
 */
const isPlain = (raw: string, title: string | null): boolean =>
  !parseCheckboxLine(raw, 0) || normalizeCompletedTitle(raw.trim()) === title

/** Tells whether a line surely had a box, because its record is named after the words behind it.
 * @example isBox('- [ ] Milk', 'Milk') // => true
 */
const isBox = (raw: string, title: string | null): boolean => {
  const box = parseCheckboxLine(raw, 0)
  return box !== null && normalizeCompletedTitle(box.title) === title
}

/** Splits a text from the spaces around it.
 * @example outerSpaces('  Tea ') // => { before: '  ', words: 'Tea', after: ' ' }
 */
function outerSpaces(text: string): {
  before: string
  words: string
  after: string
} {
  const words = text.trim()
  const start = text.indexOf(words)
  return {
    before: text.slice(0, start),
    words,
    after: text.slice(start + words.length),
  }
}
