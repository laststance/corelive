import { format } from 'date-fns'
import type { DateRange } from 'react-day-picker'

import { formatCalendarDay } from '@/lib/formatCalendarDay'
import type { CompletedPeriod } from '@/lib/utils/resolveCompletedJournalDateRange'

/** Names of the periods, as the filters show them. */
export const PERIOD_LABELS: Record<CompletedPeriod, string> = {
  all: 'All time',
  week: 'This week',
  month: 'This month',
  year: 'This year',
  'last-30-days': 'Last 30 days',
  custom: 'Custom range',
}

/** The same periods inside a sentence, after the name of a category. */
const PERIOD_IN_SENTENCE: Record<Exclude<CompletedPeriod, 'custom'>, string> = {
  all: '',
  week: 'this week',
  month: 'this month',
  year: 'this year',
  'last-30-days': 'in the last 30 days',
}

/**
 * Says where the journal has looked, for the sentence about an empty result.
 * @returns Nothing when it looked everywhere.
 * @example describeScope('Work', 'year', undefined) // => 'in Work this year'
 * @example describeScope(undefined, 'year', undefined) // => 'in this year'
 */
export function describeScope(
  categoryName: string | undefined,
  period: CompletedPeriod,
  range: DateRange | undefined,
): string {
  const time =
    period === 'custom'
      ? `in the days ${describePeriod(period, range)}`
      : PERIOD_IN_SENTENCE[period]
  if (categoryName !== undefined) return `in ${categoryName} ${time}`.trim()
  return time && !time.startsWith('in ') ? `in ${time}` : time
}

/**
 * Names a period of the journal; a custom one by its two days and their year.
 * The button of the periods and the sentence about an empty result use it.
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
