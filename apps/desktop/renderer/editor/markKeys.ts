import { lineMarkAt, type NoteChange } from '@corelive/live-editor/line-marks'
import type { KeyboardEvent } from 'react'

/** How far each delete of the browser reaches when nothing is selected, in the words of `Selection.modify`. */
export const DELETE_REACH: Readonly<
  Record<string, readonly [direction: string, granularity: string]>
> = {
  deleteContentBackward: ['backward', 'character'],
  deleteWordBackward: ['backward', 'word'],
  deleteSoftLineBackward: ['backward', 'lineboundary'],
  deleteHardLineBackward: ['backward', 'paragraphboundary'],
  deleteContentForward: ['forward', 'character'],
  deleteWordForward: ['forward', 'word'],
  deleteSoftLineForward: ['forward', 'lineboundary'],
  // At the end of a row it takes the line break, which the names of `modify` cannot say.
  deleteHardLineForward: ['forward', 'character'],
}

/** Which rule of {@link keepLineMarks} a change of the browser follows, or null when it has chosen its place already.
 * @example changeOf(event) // => 'insert' for a typed letter
 */
export function changeOf({
  inputType,
  data,
}: globalThis.InputEvent): NoteChange | null {
  switch (inputType) {
    case 'insertLineBreak':
      return 'lineBreak'
    case 'insertText':
    case 'insertTranspose':
      return 'insert'
    case 'insertFromPaste':
    case 'insertFromDrop':
      return data?.endsWith('\n') ? 'lineBreak' : 'paste'
    case 'deleteByCut':
    case 'deleteByDrag':
      // The clipboard has the text by now, so exactly that text has to go.
      return null
    default:
      // Undo brings its own text back, and an input method is asked with its first key.
      return inputType.startsWith('delete') ? 'delete' : null
  }
}

/** Puts the caret at the first word when it stands between the hidden characters of a mark.
 * A selection keeps its place, because it can mean the whole line.
 * @example stepOutOfMark(field)
 */
export function stepOutOfMark(field: HTMLTextAreaElement): void {
  const { value, selectionStart, selectionEnd } = field
  if (selectionStart !== selectionEnd) return
  const mark = lineMarkAt(value, selectionStart)
  if (mark && selectionStart >= mark.start && selectionStart < mark.end)
    field.setSelectionRange(mark.end, mark.end)
}

/** The keys of every Mac text field that move the caret by one letter. */
const ARROW_STEPS: Readonly<Record<string, 'left' | 'right'>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
}
const CONTROL_STEPS: Readonly<Record<string, 'left' | 'right'>> = {
  b: 'left',
  f: 'right',
}

/** Moves the caret, or the moving end of a selection, over a mark before the browser takes one step.
 * Without it, six presses of an arrow key would show no change.
 * @example stepOverMark(event) // on each key that goes down
 */
export function stepOverMark(event: KeyboardEvent<HTMLTextAreaElement>): void {
  const { key, metaKey, ctrlKey, shiftKey: isExtending } = event
  const step = ARROW_STEPS[key] ?? (ctrlKey ? CONTROL_STEPS[key] : undefined)
  // Command goes to the edge of the row, where the caret is put in front of the words afterwards.
  if (metaKey || !step) return
  const field = event.currentTarget
  const { value, selectionStart, selectionEnd, selectionDirection } = field
  // An arrow without Shift only puts a selection away.
  if (selectionStart !== selectionEnd && !isExtending) return
  const isBackward = selectionDirection === 'backward'
  const moving = isBackward ? selectionStart : selectionEnd
  const mark = lineMarkAt(value, moving)
  if (!mark) return
  const isLeft = step === 'left'
  const isAtMark = isLeft
    ? moving === mark.end
    : moving >= mark.start && moving < mark.end
  if (!isAtMark) return
  const next = isLeft ? mark.start : mark.end
  const resting = isExtending
    ? isBackward
      ? selectionEnd
      : selectionStart
    : next
  field.setSelectionRange(
    Math.min(resting, next),
    Math.max(resting, next),
    next < resting ? 'backward' : 'forward',
  )
}
