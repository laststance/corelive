import { rowAt } from './liveEditorUtils'

/** `- [ ] ` or `- [x] ` with its indentation, the only characters that the note shows as a sign beside the words. */
const MARK = /^[ \t]*(- \[([ x])\] )/

/**
 * What the font of `line-marks.css` gives no width. For it a space is any character outside printable
 * ASCII, such as a Japanese one. A tab or a line break always ends a run of letters, so it is no match.
 */
const HIDDEN_BY_FONT = /-[^!-~\t\n]\[[^!-wy-~\t\n]\][^!-~\t\n]/u

/** What the font also hides inside Hebrew, Arabic and the writing of their family, where it reads a box from its end. */
const HIDDEN_FROM_END = /[^!-~\t\n]\[[^!-~\t\n]\][^!-~\t\n]-/u
const RIGHT_TO_LEFT =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u

/** Where the mark of a row stands, and whether its line is finished. */
export interface LineMark {
  start: number
  end: number
  isFinished: boolean
}

/** Finds the mark at the start of a row.
 * @param offset - Where the row starts in the note.
 * @returns The place of its six characters, or null for a row without one.
 * @example readLineMark('- [x] Ship it') // => { start: 0, end: 6, isFinished: true }
 */
export function readLineMark(row: string, offset = 0): LineMark | null {
  const match = MARK.exec(row)
  if (!match) return null
  const end = offset + match[0].length
  return { start: end - match[1]!.length, end, isFinished: match[2] === 'x' }
}

/** Finds the mark of the row that holds a place in the note.
 * @example lineMarkAt('One\n- [x] Two', 12) // => { start: 4, end: 10, isFinished: true }
 */
export function lineMarkAt(text: string, place: number): LineMark | null {
  const { row, start } = rowAt(text, place)
  return readLineMark(row, start)
}

/**
 * Tells whether the marks of a note can be hidden without hiding anything that somebody wrote.
 *
 * The font hides its pattern everywhere, so a mark in the middle of a sentence would go away too.
 * The note then shows all marks as plain characters. {@link SharedEditorSurface} asks for each text.
 * @example canHideLineMarks('- [x] Ship it') // => true
 * @example canHideLineMarks('Type - [x] here') // => false
 */
export function canHideLineMarks(text: string): boolean {
  if (HIDDEN_FROM_END.test(text) && RIGHT_TO_LEFT.test(text)) return false
  // Most notes have no bracket at all.
  if (!HIDDEN_BY_FONT.test(text)) return true
  return text
    .split('\n')
    .every(
      (row) => !HIDDEN_BY_FONT.test(row.slice(readLineMark(row)?.end ?? 0)),
    )
}

/** A change of the note that is about to happen. `lineBreak` is also a text that ends with one, and `cut` a drag. */
export type NoteChange = 'insert' | 'lineBreak' | 'delete' | 'cut'

/**
 * Moves the ends of a change out of the hidden marks, so that no part of one is left behind.
 *
 * The browser does not know that `- [x] ` is one sign. {@link useEditorInput} asks before each change.
 * @param start - Where the change starts, also for a delete that has no selection.
 * @param end - Where it ends; the same place for plain typing.
 * @returns The range to change instead. It is the given one when no mark is touched.
 * @example keepLineMarks('- [x] Ship it', 0, 10, 'insert') // => [6, 10], the line stays finished
 * @example keepLineMarks('One\n- [x] Two', 3, 4, 'delete') // => [3, 10], the rows become one
 */
export function keepLineMarks(
  text: string,
  start: number,
  end: number,
  change: NoteChange,
): [start: number, end: number] {
  const first = rowAt(text, start)
  const last = rowAt(text, end)
  const mark = readLineMark(last.row, last.start)
  if (!mark) return [start, end]
  // Return before the first word makes room above the line and does not cut its mark off.
  if (start === end)
    return change === 'lineBreak' && start === mark.end
      ? [last.start, last.start]
      : [start, end]
  const isOneRow = first.start === last.start
  if (isOneRow)
    // Some words were chosen from the edge, where nobody sees that the mark belongs to them. With all words the
    // line itself is meant. A cut has the mark on the clipboard, so both go together and come back together.
    return change !== 'cut' &&
      start >= mark.start &&
      start < mark.end &&
      end > mark.end &&
      end < last.start + last.row.length
      ? [mark.end, end]
      : [start, end]
  if (end > mark.end) return [start, end]
  // Whole rows above go away and leave this one as it is; a line break in their place does too.
  const isLeftWhole =
    change === 'lineBreak' || (change !== 'insert' && start === first.start)
  if (isLeftWhole) return [start, Math.min(end, last.start)]
  // Two rows become one, and a mark in the middle of it would only be letters.
  return [start, mark.end]
}
