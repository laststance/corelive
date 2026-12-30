import { match } from 'ts-pattern'

import {
  HEATMAP_LEVEL_TOKENS,
  getHeatmapIntensityFromCount,
} from '@/lib/heatmap-intensity'

interface DayState {
  bandToken: string
  name: string
  voice: string
  isCathedralLit: boolean
}

/**
 * Turns a day's completion count into its name, its line of copy and its heatmap color.
 *
 * The heatmap tooltip and {@link DayDetailDialog} both call it, so one day never gets two names.
 * Intensity and color come from heatmap-intensity.ts, so the dialog band and the cell agree too.
 * @param dayCount - Completed tasks on the day.
 * @returns The day's lower-case name, voice line, color token, and whether the dialog glows.
 * @example
 * getDayState(0).name  // => 'rest day'
 * getDayState(2).name  // => 'good day'
 * getDayState(22).isCathedralLit // => true
 */
export function getDayState(dayCount: number): DayState {
  const intensity = getHeatmapIntensityFromCount(dayCount)
  // Color depends on intensity alone; the match below only varies the words.
  const bandToken = HEATMAP_LEVEL_TOKENS[intensity]
  return match(intensity)
    .with(0, () => ({
      bandToken,
      name: 'rest day',
      voice: 'Rest days are days too. The cathedral keeps the light on.',
      isCathedralLit: false,
    }))
    .with(1, () => ({
      bandToken,
      name: 'started',
      voice: 'One thing landed. That counts.',
      isCathedralLit: false,
    }))
    .with(2, () => ({
      bandToken,
      name: 'good day',
      voice: 'A productive rhythm — solid showing.',
      isCathedralLit: false,
    }))
    .with(3, () => ({
      bandToken,
      name: 'full day',
      voice: 'The day kept its rhythm — quietly full.',
      isCathedralLit: false,
    }))
    .with(4, () => ({
      bandToken,
      name: 'cathedral lit',
      voice: "The day held everything. That's not a fluke.",
      isCathedralLit: true,
    }))
    .exhaustive()
}
