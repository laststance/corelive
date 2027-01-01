import { lineMarkAt } from '@corelive/live-editor/line-marks'
import type { KeyboardEvent } from 'react'

/** The keys of every Mac text field that move the caret by one letter. */
const ARROW_STEPS: Readonly<Record<string, 'left' | 'right'>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
}
const CONTROL_STEPS: Readonly<Record<string, 'left' | 'right'>> = {
  b: 'left',
  f: 'right',
}

/** Moves the caret over a hidden mark before the browser takes one step, so that no press seems to do nothing.
 *
 * It is the only thing that LiveEditor does for a hidden mark: no other key, click or text means something else there.
 * With Shift, or with something selected, the browser does what it does in every text field.
 * @example stepOverMark(event) // on each key that goes down in the note
 */
export function stepOverMark(event: KeyboardEvent<HTMLTextAreaElement>): void {
  const { key, metaKey, ctrlKey, shiftKey } = event
  const step = ARROW_STEPS[key] ?? (ctrlKey ? CONTROL_STEPS[key] : undefined)
  // Command goes to the edge of the row.
  if (metaKey || shiftKey || !step) return
  const field = event.currentTarget
  const { value, selectionStart: caret, selectionEnd } = field
  const mark = lineMarkAt(value, caret)
  if (!mark || caret !== selectionEnd) return
  if (step === 'left' && caret > mark.start && caret <= mark.end)
    field.setSelectionRange(mark.start, mark.start)
  if (step === 'right' && caret >= mark.start && caret < mark.end)
    field.setSelectionRange(mark.end, mark.end)
}
