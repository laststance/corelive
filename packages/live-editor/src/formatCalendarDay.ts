const LONG_DAY = {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
} as const

/** The only two date styles of the product (DESIGN.md "Dates"), plus the long one with its weekday. */
const CALENDAR_DAY_FORMATS = {
  long: new Intl.DateTimeFormat('en-US', LONG_DAY),
  longWithWeekday: new Intl.DateTimeFormat('en-US', {
    ...LONG_DAY,
    weekday: 'long',
  }),
  short: new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }),
}

/**
 * Writes a calendar day the same way everywhere on the Dashboard and in the Mac app.
 *
 * It formats in UTC, so the day never shifts for visitors west of UTC. The heatmap tooltip, day
 * dialog, journal headings, activity range, chart, Sunday recap and "Your year" all call it.
 * @param isoDate - A YYYY-MM-DD day key.
 * @param style - `short` is for tight spaces only: the chart axis and the custom range button.
 * @returns The readable day.
 * @example
 * formatCalendarDay('2026-12-30') // => 'December 30, 2026'
 * formatCalendarDay('2026-12-30', 'short') // => 'Dec 30'
 */
export function formatCalendarDay(
  isoDate: string,
  style: keyof typeof CALENDAR_DAY_FORMATS = 'long',
): string {
  return CALENDAR_DAY_FORMATS[style].format(new Date(`${isoDate}T00:00:00Z`))
}
