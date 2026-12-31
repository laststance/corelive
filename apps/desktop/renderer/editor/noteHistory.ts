import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'

import type { TextEditRange } from './rowIdentity'
import {
  composeChanges,
  joinChange,
  type ChangeRun,
  type TextChange,
} from './textHistory'

/** A finished line as Details, Your year and the note list it, for a second finish after Undo. */
export interface UndoneLine {
  id: string
  title: string | null
  /** The words as they were typed. The title can have another name from CoreLive Dashboard. */
  rawText?: string
  /** The row that had the words; it is a new one after the line had cleared away. */
  lineId?: string
  completedAt: number
  timezone?: string | null
  /** Where the line was listed, which can differ from the note with its text. */
  categoryId?: string | null
}

/** A line that was finished in this window, for Command+Z. */
export interface FinishedHere extends UndoneLine {
  noteId: string
}

/** A finished line that a step changed: its text before, and where it stood, counted from the start of the change. */
export interface ChangedLine {
  id: string
  text: string
  offset: number
}

/** Letters that somebody typed or deleted, or a pasted text. */
interface TextStep {
  kind: 'text'
  change: TextChange
  /** Counts up with every step, so that an answer from main finds its place among them. */
  order: number
  /** What the next letter has to be to belong to this step. */
  run: ChangeRun
  /** The finished lines that it changed. */
  lines: ChangedLine[]
}

/** A line that was finished, or one that was opened with its check mark. Its record needs main, and not only its text. */
export interface LineStep {
  kind: 'finish' | 'open'
  /** Null when a later change has made the place unknown. */
  change: TextChange | null
  order: number
  line: FinishedHere
}

/** What Command+Z takes back. */
export type Step = LineStep | TextStep

/** The two sides of a history: what can be taken back, and what can be done again. */
export type Side = 'past' | 'future'

/** More steps than anyone takes back one by one. */
const MOST_STEPS = 500

/**
 * The steps of one note, for Command+Z and Shift+Command+Z.
 *
 * Chromium forgets what was typed when a line is finished, so {@link DurableEditorStore} keeps one of these for each
 * note until CoreLive quits. It only knows texts and places; the store writes the note and asks main for the records.
 * @example history.type({ start: 3, removed: '', inserted: 's' }, [], null, 7)
 */
export class NoteHistory {
  /** The newest step stands at the end of both sides. */
  readonly past: Step[] = []
  readonly future: Step[] = []
  /** The rows that the note had when another one was opened, or null while it is open. */
  leftRows: DraftRow[] | null = null

  /** Adds typed, deleted or pasted text, to the last step when it goes on with it.
   * @param lines - The finished lines that it changed.
   * @param run - What the next letter has to be to belong to it.
   * @param order - The place among all steps.
   * @param joinsAfter - The last step may only take it when it is newer than this one, because an answer stands between them.
   * @example history.type(change, lines, 'insert', 8, 0)
   */
  type(
    change: TextChange,
    lines: ChangedLine[],
    run: ChangeRun,
    {
      order,
      joinsAfter,
      isComposing,
    }: {
      order: number
      joinsAfter: number
      isComposing: boolean
    },
  ): void {
    const last = this.past.at(-1)
    const joined =
      last?.kind === 'text' && last.order > joinsAfter
        ? joinChange(last.change, last.run, change, isComposing)
        : null
    if (last?.kind !== 'text' || !joined) {
      this.add({ kind: 'text', change, order, run, lines })
      return
    }
    const moved = last.change.start - joined.start
    const known = new Set(last.lines.map(({ id }) => id))
    last.lines = [
      ...last.lines.map((line) => ({ ...line, offset: line.offset + moved })),
      // A line that the step has changed before keeps the text from its beginning.
      ...lines
        .filter(({ id }) => !known.has(id))
        .map((line) => ({
          ...line,
          offset:
            placeBefore(last.change, change.start + line.offset) - joined.start,
        })),
    ]
    last.change = joined
    this.future.length = 0
  }

  /** Adds a new step, and forgets what was taken back before it.
   * @param index - Where it belongs when newer steps were made while main answered.
   * @example history.add(step)
   */
  add(step: Step, index = this.past.length): void {
    this.past.splice(index, 0, step)
    if (this.past.length > MOST_STEPS)
      this.past.splice(0, this.past.length - MOST_STEPS)
    this.future.length = 0
  }

  /** Finds the first step that is newer than an answer from main.
   * @example history.indexAfter(pending.order)
   */
  indexAfter(order: number): number {
    const index = this.past.findIndex((step) => step.order > order)
    return index < 0 ? this.past.length : index
  }

  /** Lets both sides follow a change that no step has, such as a line of an agent or the daily lines.
   * @example history.follow({ start: 0, removed: '', inserted: 'New\n' })
   */
  follow(change: TextChange): void {
    this.move('past', this.past.length, change)
    this.move('future', this.future.length, change)
  }

  /** Lets the steps below a place follow a change, from the newest to the oldest, because each one stands in the text
   * that the one before it left. A step whose own letters were changed cannot be found any more, nor can older ones.
   * @param count - How many of the oldest steps stand below the change. The others are not looked at.
   * @param from - Leaves the steps below this index alone.
   * @param returned - A finished line that came back with this change. Steps that deleted it have nothing to bring back.
   * @returns The change as it stands before all of these steps, or null when that cannot be said.
   * @example history.move('past', 3, change)
   */
  move(
    side: Side,
    count: number,
    change: TextChange,
    { from = 0, returned }: { from?: number; returned?: string } = {},
  ): TextChange | null {
    const steps = this[side]
    let outside: TextChange | null = change
    for (let index = count - 1; index >= from && outside; index--) {
      const step = steps[index]!
      if (
        step.kind === 'text' &&
        step.lines.some(({ id }) => id === returned)
      ) {
        outside = composeChanges(step.change, outside)
        steps.splice(index, 1)
        if (!outside) this.forget(side, index)
        continue
      }
      const moved: Moved | null =
        step.change && followOne(step.change, outside, side === 'future')
      if (moved) {
        step.change = moved.step
        outside = moved.outside
        continue
      }
      // A finished line that clears away later belongs to its finish, which brings all of it back.
      const cleared: TextChange | null =
        side === 'past' && step.kind === 'finish' && step.change
          ? clearLater(step.change, outside)
          : null
      if (cleared) {
        step.change = cleared
        return null
      }
      this.forget(side, index + 1)
      outside = null
    }
    return outside
  }

  /** Forgets typing whose place is not known any more. A finished line is found by its record all the same.
   * @param count - How many of the oldest steps are meant.
   * @example history.forget('past', 3)
   */
  forget(side: Side, count: number): void {
    const steps = this[side]
    const kept = steps
      .slice(0, count)
      .filter((step): step is LineStep => step.kind !== 'text')
    for (const step of kept) step.change = null
    steps.splice(0, count, ...kept)
  }

  /** Finds the steps that finished or opened a line.
   * @example history.stepsOf(completionId)
   */
  stepsOf(completionId: string): LineStep[] {
    return [...this.past, ...this.future].filter(
      (step): step is LineStep =>
        step.kind !== 'text' && step.line.id === completionId,
    )
  }

  /** Lets all steps know a line under its new completion, after it was finished again.
   * @example history.rename(replacesId, command.completionId)
   */
  rename(before: string, after: string): void {
    for (const step of [...this.past, ...this.future])
      if (step.kind !== 'text') {
        if (step.line.id === before) step.line = { ...step.line, id: after }
      } else if (step.lines.some(({ id }) => id === before))
        step.lines = step.lines.map((line) =>
          line.id === before ? { ...line, id: after } : line,
        )
  }
}

type Moved = { step: TextChange; outside: TextChange }

/** Moves one step and a change from outside past each other, or gives null when they touch the same letters.
 * @param isUndone - The step is taken back now, so its old text stands in the note.
 * @example followOne({ start: 3, removed: '', inserted: 's' }, { start: 0, removed: '', inserted: 'New\n' }, false)
 */
function followOne(
  step: TextChange,
  outside: TextChange,
  isUndone: boolean,
): Moved | null {
  const here = isUndone ? step.removed : step.inserted
  const other = isUndone ? step.inserted : step.removed
  const end = outside.start + outside.removed.length
  // Both only insert at one place: whole lines go above it, and anything else behind.
  const isAbove =
    here === '' &&
    outside.removed === '' &&
    outside.start === step.start &&
    outside.inserted.endsWith('\n')
  if (!isAbove && outside.start >= step.start + here.length)
    return {
      step,
      outside: {
        ...outside,
        start: outside.start + other.length - here.length,
      },
    }
  if (end > step.start) return null
  return {
    step: {
      ...step,
      start: step.start + outside.inserted.length - outside.removed.length,
    },
    outside,
  }
}

/** Puts a finish and the later clearing of its line together, or gives null for any other change.
 * @example clearLater({ start: 0, removed: '', inserted: '- [x] ' }, { start: 0, removed: '- [x] Tea\n', inserted: '' })
 */
function clearLater(
  finish: TextChange,
  outside: TextChange,
): TextChange | null {
  const isWhole =
    outside.inserted === '' &&
    outside.start <= finish.start &&
    outside.start + outside.removed.length >=
      finish.start + finish.inserted.length
  return isWhole ? composeChanges(finish, outside) : null
}

/** Finds where a place in the text after a change was before it.
 * @example placeBefore({ start: 3, removed: 'ab', inserted: '' }, 5) // => 7
 */
const placeBefore = (
  { start, removed, inserted }: TextChange,
  place: number,
): number => (place < start ? place : place + removed.length - inserted.length)

/** Names the finished lines among some rows, with their places counted from the start of a change.
 * @param ids - The rows that the change removes.
 * @example changedLines(rows, new Set(edit.removedIds), change.start)
 */
export function changedLines(
  rows: readonly DraftRow[],
  ids: ReadonlySet<string>,
  start: number,
): ChangedLine[] {
  const lines: ChangedLine[] = []
  let place = 0
  for (const { id, text, completionId } of rows) {
    if (completionId && ids.has(id))
      lines.push({ id: completionId, text, offset: place - start })
    place += text.length + 1
  }
  return lines
}

/** Gives rows that came back at their old places the records that they had there.
 * @returns The rows; only those that change are new objects.
 * @example const rows = returnLines(change.rows, step.lines, change.start)
 */
export function returnLines(
  rows: readonly DraftRow[],
  lines: readonly ChangedLine[],
  start: number,
): DraftRow[] {
  const here = new Set(rows.map(({ completionId }) => completionId))
  const wanted = new Map(
    lines
      .filter(({ id }) => !here.has(id))
      .map(({ id, text, offset }) => [start + offset, { id, text }]),
  )
  let place = 0
  return rows.map((row) => {
    const line = wanted.get(place)
    place += row.text.length + 1
    return line?.text === row.text && !row.completionId
      ? { ...row, completionId: line.id }
      : row
  })
}

/** The place of an edit, for the rows. */
export const rangeOf = ({ start, removed }: TextChange): TextEditRange => ({
  start,
  end: start + removed.length,
})
