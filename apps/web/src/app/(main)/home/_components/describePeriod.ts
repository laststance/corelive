import { format } from 'date-fns'
import type { DateRange } from 'react-day-picker'

import { formatCalendarDay } from '@/lib/formatCalendarDay'
import type { CompletedPeriod } from '@/lib/utils/resolveCompletedJournalDateRange'

/** Names of the periods, as the filters show them. */
export const PERIOD_LABELS: Record<CompletedPeriod, string> = {
  all: 'All',
  week: 'This week',
  month: 'This month',
  year: 'This year',
  'last-30-days': 'Last 30 days',
  custom: 'Custom range',
}

/**
 * Names a period of the journal; a custom one by its two days and their year.
 * The button of the other periods and the sentence about an empty result use it.
 * @param period - The chosen period.
 * @param range - Its days, when it is a custom one.
 * @example describePeriod('custom', { from: sep1, to: sep9 }) // => 'Sep 1 – Sep 9, 2026'
 */
export function describePeriod(
  period: CompletedPeriod,
  range: DateRange | undefined,
): string {
  if (period !== 'custom' || !range?.from || !range.to)
    return PERIOD_LABELS[period]
  const [from, to] = [range.from, range.to].map((date) => ({
    label: formatCalendarDay(format(date, 'yyyy-MM-dd'), 'short'),
    year: date.getFullYear(),
  })) as [{ label: string; year: number }, { label: string; year: number }]
  return from.year === to.year
    ? `${from.label} – ${to.label}, ${to.year}`
    : `${from.label}, ${from.year} – ${to.label}, ${to.year}`
}
