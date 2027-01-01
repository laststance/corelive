import { HEATMAP_LEVEL_TOKENS } from '@/lib/heatmap-intensity'

/** The fewest finished lines for each color of the heatmap. The first line already warms a category. */
const STEP_MINIMUMS = [0, 1, 20, 100, 300] as const

/**
 * Picks the color of a category, so that it gets warmer as its lines pile up.
 * {@link CategoryCircle} calls it for its circle.
 * @param total - Finished lines, subcategories included.
 * @returns A CSS color that follows the theme.
 * @example getExpColor(136) // => 'var(--hm-3)'
 */
export function getExpColor(total: number): string {
  const level = STEP_MINIMUMS.findLastIndex((minimum) => total >= minimum)
  return HEATMAP_LEVEL_TOKENS[level] ?? HEATMAP_LEVEL_TOKENS[0]
}

/** What each color stands for, for the key below the circles.
 * @example EXP_STEPS[1] // => { color: 'var(--hm-1)', label: '1–19' }
 */
export const EXP_STEPS = STEP_MINIMUMS.map((minimum, index) => {
  const next = STEP_MINIMUMS[index + 1]
  const range = next === undefined ? `${minimum}+` : `${minimum}–${next - 1}`
  return {
    color: getExpColor(minimum),
    label: minimum === 0 ? '0' : range,
  }
})
