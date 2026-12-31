import {
  FINISHED_YEAR_DAYS,
  type FinishedDay,
  type FinishedDayQuery,
  type FinishedYear,
  type FinishedYearQuery,
} from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineWorkspace,
  WorkspaceArchive,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { toLocalDayKey } from '@corelive/live-editor/day'
import { shiftIsoDate } from '@corelive/live-editor/shiftIsoDate'

import { deviceCompletionHistory } from '../mcp/historyDevice'

const HOUR_MS = 60 * 60 * 1000
/** Every time zone in use today changes its day on this grid, Nepal (+5:45) included. */
const QUARTER_MS = HOUR_MS / 4
/** The first zone to reach a day is 14 hours ahead of UTC, and the last one is 12 hours behind. */
const EARLIEST_START_MS = -14 * HOUR_MS
const LATEST_START_MS = 12 * HOUR_MS

/**
 * Finds the moment when a calendar day begins in a time zone.
 *
 * A day can last 23 or 25 hours, and in some zones it begins at 01:00, so midnight cannot be
 * calculated from an offset. {@link finishedYear} and {@link finishedDay} use the start of a day and
 * of the day after it as the borders of the day.
 * @param day - The day as YYYY-MM-DD.
 * @param timezone - An IANA zone, such as `Asia/Tokyo`.
 * @returns Epoch milliseconds of the first quarter of an hour that belongs to the day.
 * @throws RangeError when the day is no date.
 * @example localDayStart('2026-12-31', 'Asia/Tokyo') // => Date.parse('2026-12-30T15:00:00Z')
 */
export function localDayStart(day: string, timezone: string): number {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`)
  let low = utcMidnight + EARLIEST_START_MS
  let high = utcMidnight + LATEST_START_MS
  // Seven halvings reach the border between the day before and this one.
  while (low < high) {
    const quarters = Math.floor((high - low) / 2 / QUARTER_MS)
    const middle = low + quarters * QUARTER_MS
    if (toLocalDayKey(new Date(middle), timezone) >= day) high = middle
    else low = middle + QUARTER_MS
  }
  return low
}

/**
 * Counts the finished lines of this Mac for each day of a year.
 *
 * The storage worker calls it when "Your year" is open, never when a line is kept. An undone line does
 * not count, a line done twice counts twice, and a line that both files hold counts once.
 * @param state - The workspace; not changed.
 * @param archive - The settled lines, or null when there are none.
 * @param query - The last day of the year and the zone of the Mac.
 * @returns The days with finished lines, oldest first, and their sum.
 * @example finishedYear(state, archive, { lastDay: '2026-12-31', timezone: 'Asia/Tokyo' })
 */
export function finishedYear(
  state: OfflineWorkspace,
  archive: WorkspaceArchive | null,
  { lastDay, timezone }: FinishedYearQuery,
): Omit<FinishedYear, 'isArchiveUnreadable'> {
  const days = Array.from({ length: FINISHED_YEAR_DAYS }, (_, index) =>
    shiftIsoDate(lastDay, index + 1 - FINISHED_YEAR_DAYS),
  )
  const starts = days.map((day) => localDayStart(day, timezone))
  const { rows } = deviceCompletionHistory(state, archive, {
    from: starts[0]!,
    before: localDayStart(shiftIsoDate(lastDay, 1), timezone),
  })
  const counts = days.map(() => 0)
  for (const row of rows) counts[lastStartBefore(starts, row.completedAt)]!++
  return {
    days: days.flatMap((day, index) =>
      counts[index] ? [{ day, count: counts[index] }] : [],
    ),
    total: rows.length,
  }
}

/** Finds the day that a moment belongs to, for {@link finishedYear}.
 * @param starts - The start of each day, in order; the moment is not before the first one.
 * @returns The index of the last start that is not after the moment.
 * @example lastStartBefore([0, 10, 20], 15) // => 1
 */
function lastStartBefore(starts: readonly number[], moment: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (starts[middle]! <= moment) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * Reads one page of the lines that were finished on a day, newest first.
 *
 * Each line has the category it is in today, so a line whose category was deleted shows the one that
 * took over.
 * @param state - The workspace; not changed.
 * @param archive - The settled lines, or null when there are none.
 * @param query - The day, the zone of the Mac and the page.
 * @returns The page, and how many lines the day has.
 * @example finishedDay(state, null, { day: '2026-12-31', timezone: 'Asia/Tokyo', offset: 0, limit: 100 })
 */
export function finishedDay(
  state: OfflineWorkspace,
  archive: WorkspaceArchive | null,
  { day, timezone, offset, limit }: FinishedDayQuery,
): Omit<FinishedDay, 'isArchiveUnreadable'> {
  const { rows } = deviceCompletionHistory(state, archive, {
    from: localDayStart(day, timezone),
    before: localDayStart(shiftIsoDate(day, 1), timezone),
  })
  // Two lines of the same moment keep their order from page to page.
  rows.sort(
    (left, right) =>
      right.completedAt - left.completedAt || (left.id < right.id ? -1 : 1),
  )
  return {
    total: rows.length,
    lines: rows
      .slice(offset, offset + limit)
      .map(({ id, title, completedAt, categoryId }) => ({
        id,
        title,
        completedAt,
        timezone:
          (state.completions[id] ?? state.retiredCompletions[id])?.timezone ??
          (archive?.completions[id] ?? archive?.retiredCompletions[id])
            ?.timezone ??
          null,
        categoryId,
      })),
  }
}
