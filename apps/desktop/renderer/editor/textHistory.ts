import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'

import type { TextEditRange } from './rowIdentity'

/** One change of the text of a note: what stood at a place before, and what stands there now. */
export interface TextChange {
  start: number
  removed: string
  inserted: string
}

/** What the next letter has to be to go on with a change: one more, one less, or neither. */
export type ChangeRun = 'insert' | 'delete' | null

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

/** Finds the change between two states of a note by its rows, so that of two equal lines the right one is meant.
 * @returns The change, or null for equal texts.
 * @example findRowsChange([{ id: 'a', text: 'Tea' }], []) // => { start: 0, removed: 'Tea', inserted: '' }
 */
export function findRowsChange(
  before: readonly DraftRow[],
  after: readonly DraftRow[],
): TextChange | null {
  const isSame = (one?: DraftRow, two?: DraftRow): boolean =>
    one !== undefined && one.id === two?.id && one.text === two.text
  let top = 0
  while (isSame(before[top], after[top])) top++
  let below = 0
  while (
    below < before.length - top &&
    below < after.length - top &&
    isSame(before.at(-1 - below), after.at(-1 - below))
  )
    below++
  // The line break belongs to the rows above it, or to the ones below when there are none above.
  const textOf = (rows: readonly DraftRow[]): string =>
    rows
      .slice(top, rows.length - below)
      .map(({ text }, index) =>
        below > 0 ? `${text}\n` : top > 0 || index > 0 ? `\n${text}` : text,
      )
      .join('')
  const change = findChange(textOf(before), textOf(after))
  if (!change) return null
  const above = before
    .slice(0, top)
    .reduce((sum, { text }) => sum + text.length + 1, 0)
  return {
    ...change,
    start: change.start + (below === 0 && top > 0 ? above - 1 : above),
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
  return start <= text.length && text.slice(start, end) === removed
    ? text.slice(0, start) + inserted + text.slice(end)
    : null
}

/** Puts two changes that touch each other together.
 * @param second - Made in the text that the first one left.
 * @returns One change for both, or null when they are apart.
 * @example composeChanges({ start: 0, removed: '', inserted: 'Te' }, { start: 2, removed: '', inserted: 'a' })
 */
export function composeChanges(
  first: TextChange,
  second: TextChange,
): TextChange | null {
  const firstEnd = first.start + first.inserted.length
  const secondEnd = second.start + second.removed.length
  if (second.start > firstEnd || secondEnd < first.start) return null
  const above = second.removed.slice(0, Math.max(0, first.start - second.start))
  const below =
    secondEnd > firstEnd ? second.removed.slice(firstEnd - second.start) : ''
  const head = first.inserted.slice(0, Math.max(0, second.start - first.start))
  const tail =
    secondEnd < firstEnd ? first.inserted.slice(secondEnd - first.start) : ''
  const start = Math.min(first.start, second.start)
  const change = findChange(
    above + first.removed + below,
    head + second.inserted + tail,
  )
  return change
    ? { ...change, start: start + change.start }
    : { start, removed: '', inserted: '' }
}

/**
 * Lets a letter join the change before it, so that Command+Z takes back words and not single letters.
 *
 * Letters in one go, letters deleted in one go, and the parts of a Japanese word belong together. A line break and a
 * pasted text do not. {@link NoteHistory.type} asks for each change.
 * @param run - What the next letter has to be, from {@link runOf}.
 * @returns Both as one change, or null when the letter begins a step of its own.
 * @example joinChange(change, 'insert', { start: 4, removed: '', inserted: 's' }, false)
 */
export function joinChange(
  change: TextChange,
  run: ChangeRun,
  next: TextChange,
  isComposing: boolean,
): TextChange | null {
  const { start, removed, inserted } = next
  const at = start - change.start
  if (run === 'insert' && at >= 0 && !inserted.includes('\n')) {
    const isNextLetter =
      at === change.inserted.length &&
      removed === '' &&
      [...inserted].length === 1
    // An input method also writes over the letters that it has written before.
    const isWordInTheMaking =
      isComposing && at + removed.length <= change.inserted.length
    if (!isNextLetter && !isWordInTheMaking) return null
    return {
      ...change,
      inserted:
        change.inserted.slice(0, at) +
        inserted +
        change.inserted.slice(at + removed.length),
    }
  }
  if (run !== 'delete' || inserted !== '') return null
  if (start + removed.length === change.start)
    return { ...change, start, removed: removed + change.removed }
  return start === change.start
    ? { ...change, removed: change.removed + removed }
    : null
}

/** Says what the next letter has to be to join a new step.
 * @example runOf({ start: 0, removed: '', inserted: 'T' }) // => 'insert'
 */
export function runOf(
  { inserted }: TextChange,
  isComposing: boolean,
): ChangeRun {
  if (inserted === '') return 'delete'
  return isComposing || [...inserted].length === 1 ? 'insert' : null
}
