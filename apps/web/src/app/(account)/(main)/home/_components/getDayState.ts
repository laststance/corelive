import { match } from 'ts-pattern'

import {
  HEATMAP_LEVEL_TOKENS,
  getHeatmapIntensityFromCount,
} from '@/lib/heatmap-intensity'

import { describeDayCount } from './describeDayCount'

interface DayState {
  bandToken: string
  name: string
  voice: string
}

/**
 * Turns a day's completion count into its name, its line of copy and its heatmap color.
 *
 * The heatmap tooltip and {@link DayDetailDialog} both call it, so one day never gets two names.
 * Intensity and color come from heatmap-intensity.ts, so the dialog band and the cell agree too.
 * @param dayCount - Finished lines on the day.
 * @param isToday - The day is not over, so nobody can call it a rest day.
 * @returns The day's lower-case name, voice line, and color token.
 * @example
 * getDayState(0).name  // => 'rest day'
 * getDayState(2).name  // => 'good day'
 * getDayState(0, true).name // => 'still open'
 */
export function getDayState(dayCount: number, isToday = false): DayState {
  const intensity = getHeatmapIntensityFromCount(dayCount)
  // Color depends on intensity alone; the match below only varies the words.
  const bandToken = HEATMAP_LEVEL_TOKENS[intensity]
  return match(intensity)
    .with(0, () =>
      isToday
        ? {
            bandToken,
            name: 'still open',
            voice: 'Nothing finished yet. The day is still open.',
          }
        : {
            bandToken,
            name: 'rest day',
            voice: 'Rest days are days too.',
          },
    )
    .with(1, () => ({
      bandToken,
      name: 'quiet day',
      voice: 'One finished line. It counts.',
    }))
    .with(2, () => ({
      bandToken,
      name: 'good day',
      voice: 'A few finished lines. Each one counts.',
    }))
    .with(3, () => ({
      bandToken,
      name: 'full day',
      voice: 'Many finished lines in one day.',
    }))
    .with(4, () => ({
      bandToken,
      name: 'very full day',
      voice: 'So much in one day.',
    }))
    .exhaustive()
}

/**
 * Says in a few words what a day of Activity has.
 *
 * Beside one category it gives only the number. The day can have been full with other lines, so it must not
 * be called a rest day. The heatmap and the chart of the last days call it.
 * @param categoryName - The category that the page shows, when it is not all of them.
 * @example describeActivityDay(2) // => '2 finished lines, good day'
 * @example describeActivityDay(0, { categoryName: 'Work' }) // => 'no finished line in Work'
 */
export function describeActivityDay(
  dayCount: number,
  {
    isToday = false,
    categoryName,
  }: { isToday?: boolean; categoryName?: string } = {},
): string {
  if (categoryName !== undefined)
    return `${dayCount > 0 ? describeDayCount(dayCount) : 'no finished line'} in ${categoryName}`
  const { name } = getDayState(dayCount, isToday)
  return dayCount > 0 ? `${describeDayCount(dayCount)}, ${name}` : name
}
