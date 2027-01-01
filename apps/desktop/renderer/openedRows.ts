import { useState } from 'react'

import type { LineActions, ListedLine } from './FinishedLineRow'

/** What became of a finished line after Undo. */
export interface OpenedLine {
  /** The note that has its words now. */
  noteId: string
  /** The note did not have the line any more as it was finished, so its words stand in a new line. */
  isNewLine: boolean
}

/** What {@link NativeEditor} does with a line of Details or Your year. */
export interface ViewLineActions extends Pick<
  LineActions<ListedLine>,
  'onMove' | 'onOpenNote'
> {
  /** Opens the line; null when nothing was opened. */
  onUndo: (line: ListedLine) => Promise<OpenedLine | null>
  /** Finishes it with its old time, and gives its new record this id; tells whether it did. */
  onFinishAgain: (
    line: ListedLine,
    noteId: string,
    againId: string,
  ) => Promise<boolean>
}

/** A row of a list of finished lines. */
export interface LineRow<Line> {
  /** Stays the same when the line is opened and finished again, although it gets a new id then. */
  key: string
  line: Line
  /** Null while the line is finished. */
  opened: OpenedLine | null
}

/** A line that Undo opened in this view. */
interface Opened<Line> {
  key: string
  line: Line
  opened: OpenedLine
  /** The id that "Finish again" gave it. The row changes back when main lists it. */
  againId?: string
}

/** Puts a row at its place by time, the newest first, and equal times by id, as main sorts them.
 * @example place(rows, row)
 */
function place<Line extends ListedLine>(
  rows: LineRow<Line>[],
  row: LineRow<Line>,
): void {
  const isBelow = ({ line }: LineRow<Line>): boolean =>
    line.completedAt < row.line.completedAt ||
    (line.completedAt === row.line.completedAt && line.id > row.line.id)
  const at = rows.findIndex(isBelow)
  rows.splice(at < 0 ? rows.length : at, 0, row)
}

/**
 * Keeps the row of a line in its place after Undo, until the view closes.
 *
 * Main no longer lists an open line. Without its row, the next one would move under the pointer, and the second
 * press of a double-click would open that one too. {@link NativeDetails} and {@link YourYear} list lines with it.
 * @returns The rows for what main lists, and the actions for {@link FinishedLineRow}.
 * @example const { rowsOf, actions } = useOpenedRows(lineActions)
 */
export function useOpenedRows<Line extends ListedLine>({
  onUndo,
  onFinishAgain,
  ...others
}: ViewLineActions): {
  /**
   * Gives the rows for lines that main lists, with the opened ones between them.
   * @param isListed - Whether an opened line belongs to this list, such as to the day that is shown.
   * @example rowsOf(page.completions, () => true)
   */
  rowsOf: (
    lines: readonly Line[],
    isListed: (line: Line) => boolean,
  ) => LineRow<Line>[]
  actions: LineActions<Line>
} {
  const [openedLines, setOpenedLines] = useState<readonly Opened<Line>[]>([])
  return {
    rowsOf: (lines, isListed) => {
      const rows = lines.map((line): LineRow<Line> => {
        const known = openedLines.find(
          ({ line: { id }, againId }) => id === line.id || againId === line.id,
        )
        return {
          key: known?.key ?? line.id,
          line,
          // The list can be older than the answer to Undo.
          opened: known?.line.id === line.id ? known.opened : null,
        }
      })
      for (const { key, line, opened } of openedLines)
        if (isListed(line) && rows.every((row) => row.key !== key))
          place(rows, { key, line, opened })
      return rows
    },
    actions: {
      ...others,
      onUndo: async (line): Promise<void> => {
        const opened = await onUndo(line)
        if (!opened) return
        setOpenedLines((current) => {
          const known = current.find(({ againId }) => againId === line.id)
          return [
            ...current.filter((each) => each !== known),
            { key: known?.key ?? line.id, line, opened },
          ]
        })
      },
      onFinishAgain: async (line, noteId): Promise<void> => {
        const againId = crypto.randomUUID()
        if (!(await onFinishAgain(line, noteId, againId))) return
        setOpenedLines((current) =>
          current.map((each) =>
            each.line.id === line.id ? { ...each, againId } : each,
          ),
        )
      },
    },
  }
}
