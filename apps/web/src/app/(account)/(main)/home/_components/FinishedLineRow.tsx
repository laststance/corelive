import { Check } from 'lucide-react'
import type * as React from 'react'

import { getColorDotClass } from '@/lib/category-colors'
import { formatClockTime } from '@/lib/formatClockTime'
import { getCompletionCategoryPath } from '@/lib/rollupCategoryTotals'
import { cn } from '@/lib/utils'
import type { DayDetailTask } from '@/server/schemas/completed'

/** The longest time of a day: 15:50, or 12:50 PM where people write that. */
const CLOCK_WIDTH_CH = formatClockTime(new Date(2026, 0, 1, 12, 50)).length

/**
 * One finished line: a check, the text, its category and its time.
 *
 * {@link TodaySection}, {@link CompletedJournalRow}, the day dialog and EXP+ draw it, so a line looks the
 * same wherever it stands. The text is the strongest part. The parent draws the line between rows.
 * @param entry - The finished line.
 * @param isNarrow - It stands in a narrow box, so it looks like on a phone at every width of the window.
 * @example <FinishedLineRow entry={entry} />
 */
export function FinishedLineRow({
  entry,
  isNarrow = false,
  className,
  ...props
}: React.ComponentProps<'div'> & { entry: DayDetailTask; isNarrow?: boolean }) {
  return (
    <div className={cn('flex gap-3 py-2.5', className)} {...props}>
      {/* Aligned with the first line of a long text. */}
      <Check
        className="mt-[3px] size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      {/* A phone has the category under the text; a wider screen keeps one line. */}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5',
          !isNarrow && 'sm:flex-row sm:justify-between',
        )}
      >
        <span
          data-line-text
          className="type-body wrap-anywhere min-w-0 leading-[22px] text-foreground"
        >
          {entry.title}
        </span>
        {entry.category ? (
          <span className="type-small flex min-w-0 shrink-0 items-start gap-1.5 leading-[22px] text-muted-foreground sm:max-w-[min(16rem,40%)]">
            <span
              aria-hidden="true"
              className={cn(
                'mt-[7px] size-2 shrink-0 rounded-full',
                getColorDotClass(entry.category.color),
              )}
            />
            <span className="wrap-anywhere min-w-0">
              {getCompletionCategoryPath(entry.category)}
            </span>
          </span>
        ) : null}
      </div>
      <time
        dateTime={entry.completedAt.toISOString()}
        // One width for all rows keeps the categories in one column.
        style={{ minWidth: `${CLOCK_WIDTH_CH}ch` }}
        className="shrink-0 whitespace-nowrap text-right font-mono text-xs tabular-nums leading-[22px] text-muted-foreground"
      >
        {formatClockTime(entry.completedAt)}
      </time>
    </div>
  )
}
