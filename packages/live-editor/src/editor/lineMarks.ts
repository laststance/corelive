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
