import { lineMarkAt } from '@corelive/live-editor/line-marks'
import type { KeyboardEvent } from 'react'

/** Whether the browser is about to delete what stands before the caret: a letter, a word or the start of the row.
 * @example isDeleteBackward(event) // => true for Backspace
 */
export const isDeleteBackward = ({
  inputType,
}: globalThis.InputEvent): boolean =>
  inputType.startsWith('delete') && inputType.endsWith('Backward')

/** Moves a caret out of the hidden characters of a mark, because nobody can see that place.
 * A selection stays exactly as somebody made it.
 * @example stepOutOfMark(field)
 */
export function stepOutOfMark(field: HTMLTextAreaElement): void {
  const { value, selectionStart: caret, selectionEnd } = field
  const mark = lineMarkAt(value, caret)
  if (!mark || caret !== selectionEnd) return
  if (caret >= mark.start && caret < mark.end)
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

/** Moves the caret over a mark before the browser takes one step. Without it, an arrow key could not leave the line.
 * With Shift, or with something selected, the browser does what it does in every text field.
 * @example stepOverMark(event) // on each key that goes down
 */
export function stepOverMark(event: KeyboardEvent<HTMLTextAreaElement>): void {
  const { key, metaKey, ctrlKey, shiftKey } = event
  const step = ARROW_STEPS[key] ?? (ctrlKey ? CONTROL_STEPS[key] : undefined)
  // Command goes to the edge of the row, where the caret is put in front of the words afterwards.
  if (metaKey || shiftKey || !step) return
  const field = event.currentTarget
  const { value, selectionStart: caret, selectionEnd } = field
  const mark = lineMarkAt(value, caret)
  if (!mark || caret !== selectionEnd) return
  const isLeft = step === 'left'
  const isAtMark = isLeft
    ? caret === mark.end
    : caret >= mark.start && caret < mark.end
  if (!isAtMark) return
  const next = isLeft ? mark.start : mark.end
  field.setSelectionRange(next, next)
}
