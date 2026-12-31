import type { TextEditRange } from './rowIdentity'

/** One change of the text of a note: what stood at a place before, and what stands there now. */
export interface TextChange {
  start: number
  removed: string
  inserted: string
}

/** What Command+Z takes back as one step, oldest first in a list. A finished or an opened line is one too, in the store. */
export interface HistoryStep {
  noteId: string
  /** Null when a later change has made the place unknown; only a step that does not need it stays then. */
  change: TextChange | null
}

/** Letters that somebody typed or deleted, or a pasted text. */
export interface TextStep extends HistoryStep {
  kind: 'text'
  change: TextChange
  /** What the next letter has to be to belong to this step. */
  run: 'insert' | 'delete' | null
  /** The version of the note that this step began. */
  version: number
  /** The finished lines that it changed: the text that each one had before, by its completion. */
  lines: Map<string, string>
}

/** More steps than anyone takes back one by one. */
export const MOST_STEPS = 500

/** Finds the one change between two texts. The place of the edit decides where letters repeat, as in "aaa".
 * @returns The change, or null for equal texts.
 * @example findChange('Tea', 'Teas') // => { start: 3, removed: '', inserted: 's' }
 */
export function findChange(
  before: string,
  after: string,
  range?: TextEditRange,
): TextChange | null {
  if (before === after) return null
  const most = Math.min(before.length, after.length, range?.start ?? Infinity)
  let start = 0
  while (start < most && before[start] === after[start]) start++
  let end = 0
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - end - 1] === after[after.length - end - 1]
  )
    end++
  return {
    start,
    removed: before.slice(start, before.length - end),
    inserted: after.slice(start, after.length - end),
  }
}

/** Turns a change around, for Command+Z.
 * @example reverseChange({ start: 3, removed: '', inserted: 's' }) // => { start: 3, removed: 's', inserted: '' }
 */
export const reverseChange = ({
  start,
  removed,
  inserted,
}: TextChange): TextChange => ({ start, removed: inserted, inserted: removed })

/** Makes a change, unless something else stands at its place.
 * @returns The new text, or null when the change does not fit.
 * @example applyChange('Tea', { start: 3, removed: '', inserted: 's' }) // => 'Teas'
 */
export function applyChange(
  text: string,
  { start, removed, inserted }: TextChange,
): string | null {
  const end = start + removed.length
  return text.slice(start, end) === removed
    ? text.slice(0, start) + inserted + text.slice(end)
    : null
}

/**
 * Lets a letter join the step before it, so that Command+Z takes back words and not single letters.
 *
 * Letters in one go, letters deleted in one go, and the parts of a Japanese word are one step. A line break and a
 * pasted text begin a new one. {@link DurableEditorStore.edit} asks for each change.
 * @param last - The newest step, or undefined.
 * @returns Whether the step has the change now; it is changed in place.
 * @example joinStep(step, { start: 4, removed: '', inserted: 's' }, false) // => true
 */
export function joinStep(
  last: TextStep,
  { start, removed, inserted }: TextChange,
  isComposing: boolean,
): boolean {
  const { change } = last
  const at = start - change.start
  if (last.run === 'insert' && at >= 0 && !inserted.includes('\n')) {
    const isNextLetter =
      at === change.inserted.length &&
      removed === '' &&
      [...inserted].length === 1
    // An input method also writes over the letters that it has written before.
    const isWordInTheMaking =
      isComposing && at + removed.length <= change.inserted.length
    if (!isNextLetter && !isWordInTheMaking) return false
    change.inserted =
      change.inserted.slice(0, at) +
      inserted +
      change.inserted.slice(at + removed.length)
    return true
  }
  if (last.run !== 'delete' || inserted !== '') return false
  if (start + removed.length === change.start) {
    change.removed = removed + change.removed
    change.start = start
    return true
  }
  if (start !== change.start) return false
  change.removed += removed
  return true
}

/** Says what the next letter has to be to join a new step.
 * @example runOf({ start: 0, removed: '', inserted: 'T' }) // => 'insert'
 */
export function runOf(
  { inserted }: TextChange,
  isComposing: boolean,
): TextStep['run'] {
  if (inserted === '') return 'delete'
  return isComposing || [...inserted].length === 1 ? 'insert' : null
}

/**
 * Moves the places of steps after the text changed without a step of its own, such as a line from an agent.
 *
 * It goes from the newest step to the oldest, because each one stands in the text that the next one left. From a
 * step whose own letters were changed, no older text can be found any more.
 * @param steps - The steps of one side, the newest last. They are changed in place.
 * @param isUndone - The steps are taken back now, so their old text stands in the note.
 * @returns The change as it stands before all these steps, or null when that cannot be said.
 * @example followChange(past, 'note', { start: 0, removed: '', inserted: 'New\n' }, false)
 */
export function followChange(
  steps: HistoryStep[],
  noteId: string,
  { start: at, removed, inserted }: TextChange,
  isUndone: boolean,
): TextChange | null {
  let start = at
  for (let index = steps.length - 1; index >= 0; index--) {
    const step = steps[index]!
    if (step.noteId !== noteId) continue
    const { change } = step
    if (!change) {
      forgetPlaces(steps.slice(0, index), noteId)
      return null
    }
    const here = isUndone ? change.removed : change.inserted
    const other = isUndone ? change.inserted : change.removed
    if (start >= change.start + here.length) start += other.length - here.length
    else if (start + removed.length <= change.start)
      step.change = {
        ...change,
        start: change.start + inserted.length - removed.length,
      }
    else {
      forgetPlaces(steps.slice(0, index + 1), noteId)
      return null
    }
  }
  return { start, removed, inserted }
}

/** Marks steps whose place in the text is not known any more, for {@link followChange}.
 * @example forgetPlaces(steps.slice(0, 3), 'note')
 */
function forgetPlaces(steps: HistoryStep[], noteId: string): void {
  for (const step of steps) if (step.noteId === noteId) step.change = null
}
