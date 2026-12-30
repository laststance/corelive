import { CheckCircle2 } from 'lucide-react'

import { getColorDotClass } from '@/lib/category-colors'
import { formatClockTime } from '@/lib/formatClockTime'
import { getCompletionCategoryPath } from '@/lib/rollupCategoryTotals'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

interface CompletedJournalRowProps {
  /** One merged journal entry (`Todo`-sourced or `Completed`-table-sourced). */
  entry: DayDetailTask
}

/**
 * Identifies a journal row for focus after more wins load. Both sources have independent IDs.
 * @example getJournalRowId({ source: 'completed', id: 11 }) // => 'journal-completed-11'
 */
export function getJournalRowId(
  entry: Pick<DayDetailTask, 'source' | 'id'>,
): string {
  return `journal-${entry.source}-${entry.id}`
}

/**
 * One row in the permanent completion journal — renders a finished task as a
 * win (check indicator + title + category dot + completion time). The title is the
 * strongest text in the row; the check, category and time stay quiet beside it.
 *
 * Every win is a permanent record now that the Todo write paths are retired —
 * legacy `todo`-source rows and LiveEditor `completed`-source rows both render
 * the same static filled check. Rendered by {@link CompletedTodos} for every
 * entry of `completed.journal`.
 *
 * @param entry - The merged journal entry to display.
 * @returns One borderless row; the parent list draws the hairline between rows.
 * @example
 * <CompletedJournalRow entry={entry} />
 */
export const CompletedJournalRow = function CompletedJournalRow({
  entry,
}: CompletedJournalRowProps) {
  return (
    <div
      id={getJournalRowId(entry)}
      tabIndex={-1}
      className="flex items-center gap-3 py-3"
    >
      {/* Permanent record: a static, display-only check for every source. */}
      <CheckCircle2
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      {/* Narrow screens stack the category under the title; wider ones keep one line. */}
      <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 sm:flex-row sm:items-center sm:justify-between">
        <span className="type-body min-w-0 break-words text-foreground">
          {entry.title}
        </span>
        {entry.category && (
          <span className="type-small sm:max-w-1/2 flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <span
              aria-hidden="true"
              className={cn(
                'size-2 shrink-0 rounded-full',
                getColorDotClass(entry.category.color),
              )}
            />
            <span className="wrap-anywhere min-w-0">
              {getCompletionCategoryPath(entry.category)}
            </span>
          </span>
        )}
      </div>
      {/* Completion time, right-aligned. */}
      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
        {formatClockTime(entry.completedAt)}
      </span>
    </div>
  )
}
