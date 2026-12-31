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
  const rowStart = previous
    .slice(0, prefix)
    .reduce((sum, row) => sum + row.text.length + 1, 0)
  const [before] = removed
  const isRewritten =
    before !== undefined &&
    range !== undefined &&
    hasAllWords(before.text, rowStart, range)
  if (gone) {
    const to = rows.length - suffix
    keepRecords(removed, rows, { from: prefix, to, rowStart, range })
    returnRecords(removed, rows, prefix, to, gone)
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

/** Gives a note the rows back that it had with the same text, with their names and records.
 * The rows that stayed all the time have the same name in both.
 * @param known - The rows as they were with that text.
 * @param gone - See {@link editDraftRows}.
 * @example const { rows, edit } = returnToRows(buffer.rows, known, version, buffer.gone)
 */
export function returnToRows(
  previous: readonly DraftRow[],
  known: readonly DraftRow[],
  version: number,
  gone: Map<string, string>,
): { rows: DraftRow[]; edit: DraftEdit } {
  const most = Math.min(previous.length, known.length)
  let above = 0
  while (above < most && previous[above]!.id === known[above]!.id) above++
  let below = 0
  while (
    below < most - above &&
    previous.at(-1 - below)!.id === known.at(-1 - below)!.id
  )
    below++
  const removed = previous.slice(above, previous.length - below)
  const inserted = known.slice(above, known.length - below)
  for (const { completionId, text } of removed)
    if (completionId) gone.set(completionId, text)
  for (const { completionId } of inserted)
    if (completionId) gone.delete(completionId)
  return {
    rows: [...known],
    edit: {
      version,
      removedIds: removed.map(({ id }) => id),
      inserted,
      beforeId: previous[above - 1]?.id ?? null,
      afterId: previous[previous.length - below]?.id ?? null,
      index: above,
    },
  }
}

/** Tells whether an edit takes all words of a row away, whatever spaces around them it leaves.
 * @param rowStart - Where the row starts in the note.
 * @example hasAllWords('  - [ ] Tea ', 0, { start: 8, end: 11 }) // => true
 */
function hasAllWords(
  row: string,
  rowStart: number,
  range: TextEditRange,
): boolean {
  if (row.trim() === '') return false
  const words = row.slice(readLineMark(row)?.end ?? 0).trimStart()
  return (
    range.start <= rowStart + row.length - words.length &&
    range.end >= rowStart + row.trimEnd().length
  )
}

/** Lets a finished line keep its record when an edit changes it but leaves its mark alone, so that the record gets
 * the new words. The mark of the first changed row stands before the edit, and the one of the last row behind it.
 * Another line that was pasted in its place has a mark of its own.
 * @param place - Where the changed rows start and end, in rows and in the text.
 * @example keepRecords(removed, rows, { from: 0, to: 1, rowStart: 0, range: { start: 10, end: 13 } })
 */
function keepRecords(
  removed: readonly DraftRow[],
  rows: DraftRow[],
  {
    from,
    to,
    rowStart,
    range,
  }: {
    from: number
    to: number
    rowStart: number
    range: TextEditRange | undefined
  },
): void {
  const first = removed[0]
  const last = removed.at(-1)
  if (!first || !last || from === to) return
  const give = (index: number, { completionId }: DraftRow): void => {
    const row = rows[index]!
    if (completionId && !row.completionId && readLineMark(row.text)?.isFinished)
      rows[index] = { ...row, completionId }
  }
  const isOneRow = removed.length === 1 && to - from === 1
  const mark = readLineMark(first.text, rowStart)
  const lastStart =
    rowStart +
    removed.slice(0, -1).reduce((sum, row) => sum + row.text.length + 1, 0)
  const lastMark = readLineMark(last.text, lastStart)
  // Of two lines that became one, only the words of the last one are left, behind the mark of the first one.
  if (range && first !== last && to - from === 1 && mark && lastMark) {
    const isFirstGone = range.start <= mark.end
    const left = last.text.slice(Math.max(lastMark.end, range.end) - lastStart)
    if (isFirstGone && left.trim() !== '') give(from, last)
  }
  // An edit that goes on into other rows, such as Return, leaves the first part of the line where it was.
  if (mark?.isFinished && (range ? range.start >= mark.end : isOneRow))
    give(from, first)
  if (!range) return
  // Only the spaces before it changed, or other lines were pasted between them.
  if (
    lastMark?.isFinished &&
    range.end <= lastMark.start &&
    rows[to - 1]!.text.endsWith(
      last.text.slice(Math.max(0, range.end - lastStart)),
    )
  )
    give(to - 1, last)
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
  const bare: number[] = []
  for (let index = to - 1; index >= from; index--)
    if (
      !rows[index]!.completionId &&
      readLineMark(rows[index]!.text)?.isFinished
    )
      bare.push(index)
  if (bare.length === 0) return
  // Of two lines with the same words, the one that went away last comes back first. So both start at the end.
  const idsOf = new Map<string, string[]>()
  for (const [id, text] of gone)
    if (!idsOf.get(text)?.push(id)) idsOf.set(text, [id])
  for (const index of bare) {
    const row = rows[index]!
    const completionId = idsOf.get(row.text)?.pop()
    if (completionId === undefined) continue
    rows[index] = { ...row, completionId }
    gone.delete(completionId)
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
    if (current === old.text) return rowStart + column
    // A finish and its opposite only change what stands around the words, and the mark comes before them.
    const words = [old.text, current, old.text.trim(), current.trim()].find(
      (each) =>
        each.trim() !== '' && old.text.includes(each) && current.includes(each),
    )
    if (words !== undefined) {
      const place = column - old.text.lastIndexOf(words)
      return (
        rowStart +
        current.lastIndexOf(words) +
        Math.min(Math.max(0, place), words.length)
      )
    }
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
