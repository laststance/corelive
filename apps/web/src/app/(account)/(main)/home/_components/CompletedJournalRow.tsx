import type { DayDetailTask } from '@/server/schemas/completed'

import { FinishedLineRow } from './FinishedLineRow'

/**
 * Identifies a journal row for focus after more lines load. Both sources have independent IDs.
 * @example getJournalRowId({ source: 'completed', id: 11 }) // => 'journal-completed-11'
 */
export function getJournalRowId(
  entry: Pick<DayDetailTask, 'source' | 'id'>,
): string {
  return `journal-${entry.source}-${entry.id}`
}

/**
 * One row of the journal: a finished line that can take the focus after "Retry loading more".
 *
 * Every row is a permanent record, whether it comes from the old web to-do list or from the Mac app,
 * so it has no control. {@link CompletedTodos} renders one for every entry of `completed.journal`.
 * @param entry - The finished line.
 * @example <CompletedJournalRow entry={entry} />
 */
export const CompletedJournalRow = function CompletedJournalRow({
  entry,
}: {
  entry: DayDetailTask
}) {
  return (
    <FinishedLineRow id={getJournalRowId(entry)} tabIndex={-1} entry={entry} />
  )
}
