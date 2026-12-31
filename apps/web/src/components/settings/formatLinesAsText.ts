import { formatCalendarDay } from '@/lib/formatCalendarDay'
import { formatClockTime } from '@/lib/formatClockTime'
import { getCompletionCategoryPath } from '@/lib/rollupCategoryTotals'
import { toLocalDayKey } from '@/lib/toLocalDayKey'
import type { DayDetailTask } from '@/server/schemas/completed'

/**
 * Writes finished lines as plain text, one block for each local day.
 * {@link LineExport} saves the result as a file that any editor opens.
 * @param entries - Finished lines, newest first.
 * @returns The text; every line keeps its own words, also Japanese and emoji.
 * @example
 * formatLinesAsText([milk]) // => 'Thursday, December 31, 2026\n  15:50  Buy milk  (Home)\n'
 */
export function formatLinesAsText(entries: readonly DayDetailTask[]): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const days = new Map<string, string[]>()
  for (const { completedAt, title, category } of entries) {
    const day = toLocalDayKey(completedAt, zone)
    const lines = days.get(day) ?? []
    lines.push(
      `  ${formatClockTime(completedAt)}  ${title}${category ? `  (${getCompletionCategoryPath(category)})` : ''}`,
    )
    days.set(day, lines)
  }
  return [...days]
    .map(
      ([day, lines]) =>
        `${formatCalendarDay(day, 'longWithWeekday')}\n${lines.join('\n')}\n`,
    )
    .join('\n')
}
