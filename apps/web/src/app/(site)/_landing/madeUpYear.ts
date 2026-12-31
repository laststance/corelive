import {
  getHeatmapIntensityFromCount,
  type Intensity,
} from '@corelive/live-editor/heatmap-intensity'

export const YEAR_WEEKS = 53
export const WEEK_DAYS = 7

/** Two weeks without a finished line, as every real year has some. */
const HOLIDAY = { from: 217, to: 230 }

/**
 * Turns a number into one between 0 and 1 that looks random and is always the same (SplitMix32).
 * @example scramble(1) === scramble(1) // => true
 */
function scramble(value: number): number {
  let mixed = Math.imul(value, 0x9e3779b9)
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad)
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97)
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 2 ** 32
}

/**
 * Makes the year on the start page.
 *
 * Every visitor and every render gets the same one, so the page can be kept and its picture
 * compared. The year is invented: fewer lines on weekends, more towards the end, and a holiday.
 * @returns The levels of all days before today, oldest first.
 * @example makeYear().length // => 370
 */
export function makeYear(): Intensity[] {
  return Array.from({ length: YEAR_WEEKS * WEEK_DAYS - 1 }, (_, day) => {
    if (day >= HOLIDAY.from && day <= HOLIDAY.to) return 0
    const isWeekend = day % WEEK_DAYS === 0 || day % WEEK_DAYS === 6
    const most = (isWeekend ? 3 : 7) + (day / 370) * 2
    // Squared, so that days with a few lines are common and full days are rare.
    const count = Math.floor(scramble(day + 1) ** 2 * most)
    return getHeatmapIntensityFromCount(count)
  })
}
