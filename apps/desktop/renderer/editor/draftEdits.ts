import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'
import { readLineMark } from '@corelive/live-editor/line-marks'

import type { EditorSelection } from './editorInput'
import { createLineRemapper, type TextEditRange } from './rowIdentity'

export interface DraftEdit {
  version: number
  removedIds: string[]
  inserted: DraftRow[]
  beforeId: string | null
  afterId: string | null
  index: number
  /** Other words took the place of all words of the first row, which is a new line then and no correction. */
  isRewritten?: boolean
}

/** Coalesces idle typing by stable row identity while retaining unchanged rows as merge anchors.
 * This bounds edit-history memory during a long uninterrupted typing/composition session.
 * @example const edits = diffDraftRows(base.rows, live.rows, liveVersion)
 */
export function diffDraftRows(
  base: DraftRow[],
  live: DraftRow[],
  version: number,
): DraftEdit[] {
  const positions = new Map(base.map((row, index) => [row.id, index]))
  const edits: DraftEdit[] = []
  let oldStart = 0
  let newStart = 0
  const append = (oldEnd: number, newEnd: number): void => {
    if (oldEnd === oldStart && newEnd === newStart) return
    edits.push({
      version,
      removedIds: base.slice(oldStart, oldEnd).map((row) => row.id),
      inserted: live.slice(newStart, newEnd),
      beforeId: base[oldStart - 1]?.id ?? null,
      afterId: base[oldEnd]?.id ?? null,
      index: oldStart,
    })
  }
  for (const [index, row] of live.entries()) {
    const old = positions.get(row.id)
    if (old === undefined || old < oldStart || base[old]!.text !== row.text)
      continue
    append(old, index)
    oldStart = old + 1
    newStart = index + 1
  }
  append(base.length, live.length)
  return edits
}

/** Gives unchanged occurrences their existing identities and ambiguous edited rows fresh identities.
 * Uses the same exact browser-splice remapping as the web completion controller.
 * @param gone - The finished lines that went away from the note, by their completion. It takes the ones of this
 * edit, and gives one back when its line returns, as after Command+Z or a cut and a paste. Without it, as where
 * finished lines are cleared, a line with new words is a new line.
 * @example const change = editDraftRows(rows, nextText, selection, version)
 */
export function editDraftRows(
  previous: DraftRow[],
  text: string,
  range: TextEditRange | undefined,
  version: number,
  nextId: () => string = () => crypto.randomUUID(),
  gone?: Map<string, string>,
) {
  const oldText = previous.map((row) => row.text).join('\n')
  const lines = text.split('\n')
  const kept = new Map<number, DraftRow>()
  const remap = createLineRemapper(oldText, text, range)
  for (const [index, row] of previous.entries()) {
    const next = remap(index)
    if (next !== null && lines[next] === row.text && !kept.has(next))
      kept.set(next, row)
  }
  const rows = lines.map(
    (line, index) => kept.get(index) ?? { id: nextId(), text: line },
  )
  let prefix = 0
  while (
    prefix < previous.length &&
    prefix < rows.length &&
    previous[prefix]!.id === rows[prefix]!.id
  )
    prefix++
  let suffix = 0
  while (
    suffix < previous.length - prefix &&
    suffix < rows.length - prefix &&
    previous[previous.length - suffix - 1]!.id ===
      rows[rows.length - suffix - 1]!.id
  )
    suffix++
  const removed = previous.slice(prefix, previous.length - suffix)
  const [before] = removed
  const rowStart = previous
    .slice(0, prefix)
    .reduce((sum, row) => sum + row.text.length + 1, 0)
  const isRewritten =
    before !== undefined &&
    before.text !== '' &&
    range !== undefined &&
    range.start <= (readLineMark(before.text, rowStart)?.end ?? rowStart) &&
    range.end >= rowStart + before.text.length
  if (gone) {
    const after = prefix < rows.length - suffix ? rows[prefix] : undefined
    const isOneRow = removed.length === 1 && rows.length - suffix - prefix === 1
    if (
      before?.completionId &&
      after &&
      // An edit that goes on into other rows, such as Return, leaves the first part of the line where it was.
      (isOneRow || range !== undefined) &&
      isStillFinished(before, after, rowStart, range)
    )
      rows[prefix] = { ...after, completionId: before.completionId }
    returnRecords(removed, rows, prefix, rows.length - suffix, gone)
  }
  const edit: DraftEdit = {
    version,
    removedIds: removed.map((row) => row.id),
    inserted: rows.slice(prefix, rows.length - suffix),
    beforeId: previous[prefix - 1]?.id ?? null,
    afterId: previous[previous.length - suffix]?.id ?? null,
    index: prefix,
    ...(isRewritten ? { isRewritten } : {}),
  }
  return { rows, edit }
}

/** Tells whether a changed row is still the line that was finished, so that its record gets the new words.
 * It is, as long as the edit left its mark alone. Another line that was pasted in its place has a mark of its own.
 * @param rowStart - Where the row starts in the note.
 * @example isStillFinished(before, after, 0, { start: 10, end: 13 }) // => true for a word of "- [x] Pay teh rent"
 */
function isStillFinished(
  before: DraftRow,
  after: DraftRow,
  rowStart: number,
  range: TextEditRange | undefined,
): boolean {
  const mark = readLineMark(before.text, rowStart)
  return (
    mark?.isFinished === true &&
    readLineMark(after.text)?.isFinished === true &&
    (range === undefined ||
      range.start >= mark.end ||
      // Only its indentation changed.
      range.end <= mark.start)
  )
}

/** Remembers the records of finished lines that went away, and gives them back to lines that return.
 * Without it, Return in a finished line and Command+Z would leave a check mark without a record.
 * @param from - The first new row.
 * @param to - The row after the last new one.
 * @example returnRecords(removed, rows, 0, 1, gone)
 */
function returnRecords(
  removed: readonly DraftRow[],
  rows: DraftRow[],
  from: number,
  to: number,
  gone: Map<string, string>,
): void {
  const here = new Set(
    rows.slice(from, to).flatMap(({ completionId }) => completionId ?? []),
  )
  for (const { completionId, text } of removed)
    if (completionId && !here.has(completionId)) gone.set(completionId, text)
  if (gone.size === 0) return
  // Of two lines with the same words, the one that went away last comes back first. So both start at the end.
  const newestFirst = [...gone].reverse()
  for (let index = to - 1; index >= from; index--) {
    const { completionId, ...row } = rows[index]!
    if (completionId || !readLineMark(row.text)?.isFinished) continue
    for (const [id, text] of newestFirst) {
      if (!gone.has(id)) continue
      if (text !== row.text) continue
      rows[index] = { ...row, completionId: id }
      gone.delete(id)
      break
    }
  }
}

/** Replays unacknowledged local edits over a durable clear/Undo/move without overwriting newer writing.
 * Remote additions stay intact; matching titles never identify an occurrence.
 * @example const live = applyDraftEdits(acknowledgedRows, remainingEdits)
 */
export function applyDraftEdits(
  base: DraftRow[],
  edits: readonly DraftEdit[],
): DraftRow[] {
  let rows = base.slice()
  for (const edit of edits) {
    const removed = new Set(edit.removedIds)
    const first = rows.findIndex((row) => removed.has(row.id))
    const firstRetainedIndex =
      first < 0
        ? -1
        : rows.slice(0, first).filter((row) => !removed.has(row.id)).length
    rows = rows.filter((row) => !removed.has(row.id))
    const before = rows.findIndex((row) => row.id === edit.beforeId)
    const after = rows.findIndex((row) => row.id === edit.afterId)
    const position =
      firstRetainedIndex >= 0
        ? firstRetainedIndex
        : before >= 0
          ? before + 1
          : after >= 0
            ? after
            : Math.min(edit.index, rows.length)
    const present = new Set(rows.map((row) => row.id))
    rows.splice(
      position,
      0,
      ...edit.inserted.filter((row) => !present.has(row.id)),
    )
  }
  return rows
}

/** Maps live caret/selection through acknowledged row changes, retaining the actual occurrence when possible.
 * @example const selection = remapEditorSelection(previousRows, nextRows, currentSelection)
 */
export function remapEditorSelection(
  previous: DraftRow[],
  next: DraftRow[],
  selection: EditorSelection,
): EditorSelection {
  const offset = (value: number): number => {
    let start = 0
    let index = 0
    for (; index < previous.length - 1; index++) {
      if (value <= start + previous[index]!.text.length) break
      start += previous[index]!.text.length + 1
    }
    const old = previous[index]
    const found = old ? next.findIndex((row) => row.id === old.id) : -1
    const target =
      found >= 0 ? found : Math.min(index, Math.max(0, next.length - 1))
    const rowStart = next
      .slice(0, target)
      .reduce((sum, row) => sum + row.text.length + 1, 0)
    if (found < 0 || !old) return rowStart
    const current = next[found]!.text
    const column = Math.min(Math.max(0, value - start), old.text.length)
    let suffix = 0
    while (
      suffix < old.text.length &&
      suffix < current.length &&
      old.text[old.text.length - suffix - 1] ===
        current[current.length - suffix - 1]
    )
      suffix++
    return (
      rowStart +
      Math.max(
        0,
        Math.min(
          current.length,
          column >= old.text.length - suffix
            ? column + current.length - old.text.length
            : column,
        ),
      )
    )
  }
  return {
    start: offset(selection.start),
    end: offset(selection.end),
    direction: selection.direction,
  }
}
