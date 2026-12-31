import { FINISHED_YEAR_DAYS } from '@corelive/desktop-contract/offline-editor-api'
import { shiftIsoDate } from '@corelive/live-editor/shiftIsoDate'

const DAYS_IN_WEEK = 7
/** The smallest and the largest cell of the heatmap (DESIGN.md, The Heatmap Cathedral Rule). */
const MIN_CELL_PX = 12
const MAX_CELL_PX = 32
export const CELL_GAP_PX = 2
/** Below this width the weekday names are single letters and a line has its category below it. */
const NARROW_PX = 400
const WEEKDAY_NAMES_PX = 32
const WEEKDAY_LETTERS_PX = 18

/** Whether the pane has room for one row less beside the text.
 * @example isNarrow(278) // => true
 */
export function isNarrow(width: number): boolean {
  return width < NARROW_PX
}

/** The first of the 365 days that end with `lastDay`.
 * @example firstDayOfYear('2026-12-31') // => '2026-01-01'
 */
export function firstDayOfYear(lastDay: string): string {
  return shiftIsoDate(lastDay, 1 - FINISHED_YEAR_DAYS)
}

/** The weekday of a calendar day, 0 for Sunday.
 * @example weekdayOf('2026-12-31') // => 4
 */
function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay()
}

/** One part of the year in the grid: some weeks beside each other. */
interface YearBand {
  /** Each week from Sunday to Saturday; a day outside the 365 is null. */
  weeks: (string | null)[][]
  /** Month names with the week they stand above. */
  months: { week: number; name: string }[]
}

interface YearLayout {
  cellPx: number
  weekdayPx: number
  bands: YearBand[]
}

/**
 * Wraps the weeks of a year into bands, so a narrow window shows all of it.
 *
 * {@link YearGrid} calls it for each new width. One band lets its cells grow. More bands keep the
 * smallest cell, because the lines of the open day need the height.
 * @param lastDay - Today; the year has the 365 days that end with it.
 * @param width - The measured width of the pane's content, in pixels.
 * @returns The size of a cell and what each band holds.
 * @example layoutYear('2026-12-31', 430).bands.length // => 2
 */
export function layoutYear(lastDay: string, width: number): YearLayout {
  const firstDay = firstDayOfYear(lastDay)
  const firstSunday = shiftIsoDate(firstDay, -weekdayOf(firstDay))
  const weekCount = Math.ceil(
    (weekdayOf(firstDay) + FINISHED_YEAR_DAYS) / DAYS_IN_WEEK,
  )
  const weeks = Array.from({ length: weekCount }, (_, week) =>
    Array.from({ length: DAYS_IN_WEEK }, (__, weekday) => {
      const day = shiftIsoDate(firstSunday, week * DAYS_IN_WEEK + weekday)
      return day < firstDay || day > lastDay ? null : day
    }),
  )
  const weekdayPx = isNarrow(width) ? WEEKDAY_LETTERS_PX : WEEKDAY_NAMES_PX
  // The last cell of a band needs no gap after it.
  const room = width - weekdayPx + CELL_GAP_PX
  const fitting = Math.max(1, Math.floor(room / (MIN_CELL_PX + CELL_GAP_PX)))
  const bandCount = Math.ceil(weekCount / fitting)
  const weeksPerBand = Math.ceil(weekCount / bandCount)
  const grownPx = Math.floor(room / weekCount) - CELL_GAP_PX
  return {
    cellPx:
      bandCount === 1
        ? Math.min(MAX_CELL_PX, Math.max(MIN_CELL_PX, grownPx))
        : MIN_CELL_PX,
    weekdayPx,
    bands: Array.from({ length: bandCount }, (_, band) => {
      const own = weeks.slice(band * weeksPerBand, (band + 1) * weeksPerBand)
      return { weeks: own, months: nameMonths(own, band === 0) }
    }),
  }
}

/** Weeks that a month name covers, so that two names never touch. */
const NAME_WEEKS = 2
const NAME_WITH_YEAR_WEEKS = 4
const MONTH_NAME = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
})

/** Chooses the month names above one band of {@link layoutYear}.
 * A band starts with the month that it continues, when there is room for the name. The first name of all
 * and each January carry the year, because the 365 days nearly always belong to two years.
 * @param weeks - The weeks of the band.
 * @param isFirstBand - Whether the year starts here.
 * @returns The names that fit, from left to right.
 * @example nameMonths(weeks, true)[0] // => { week: 0, name: 'Jan 2026' }
 */
function nameMonths(
  weeks: YearBand['weeks'],
  isFirstBand: boolean,
): YearBand['months'] {
  const starts = weeks.flatMap((days, week) => {
    const start = days.find((day) => day?.endsWith('-01'))
    // The first week names its month also when that month began before it.
    const day = start ?? (week === 0 ? days.find((each) => each) : undefined)
    return day ? [{ week, day }] : []
  })
  const names: YearBand['months'] = []
  for (const [index, { week, day }] of starts.entries()) {
    const hasYear =
      day.endsWith('-01-01') || (isFirstBand && names.length === 0)
    const room = (starts[index + 1]?.week ?? weeks.length) - week
    if (room < (hasYear ? NAME_WITH_YEAR_WEEKS : NAME_WEEKS)) continue
    const month = MONTH_NAME.format(new Date(`${day}T00:00:00Z`))
    names.push({ week, name: hasYear ? `${month} ${day.slice(0, 4)}` : month })
  }
  return names
}

/** How many days each key moves in the grid: down is a day, right is a week. */
const KEY_DAYS: Readonly<Record<string, number>> = {
  ArrowUp: -1,
  ArrowDown: 1,
  ArrowLeft: -DAYS_IN_WEEK,
  ArrowRight: DAYS_IN_WEEK,
  PageUp: -4 * DAYS_IN_WEEK,
  PageDown: 4 * DAYS_IN_WEEK,
}

/**
 * Finds the day that a key moves to in the year.
 * @param key - The `KeyboardEvent.key`.
 * @param day - The open day.
 * @param lastDay - Today.
 * @returns The new day, the same day at an end of the year, or null for a key that does not move.
 * @example dayForKey('ArrowLeft', '2026-12-31', '2026-12-31') // => '2026-12-24'
 */
export function dayForKey(
  key: string,
  day: string,
  lastDay: string,
): string | null {
  const firstDay = firstDayOfYear(lastDay)
  if (key === 'Home') return firstDay
  if (key === 'End') return lastDay
  const days = KEY_DAYS[key]
  if (days === undefined) return null
  const next = shiftIsoDate(day, days)
  // Staying put at an end keeps the weekday, so a key and its opposite always lead back.
  return next < firstDay || next > lastDay ? day : next
}
