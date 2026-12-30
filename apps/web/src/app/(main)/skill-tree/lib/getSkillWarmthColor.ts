import { HEATMAP_LEVEL_TOKENS } from '@/lib/heatmap-intensity'

/** Fewest assigned tasks for each heatmap color, from `--hm-0` to `--hm-4`. The first task already warms a skill. */
const WARMTH_MINIMUMS = [0, 1, 15, 30, 50] as const

/**
 * Picks the heatmap color for a skill, so a node warms as work gathers under it.
 * {@link SkillNodeCircle} calls it for its fill.
 * @param taskCount - Tasks assigned to the skill, deleted source tasks included.
 * @returns A CSS color that follows the active theme.
 * @example getSkillWarmthColor(12) // => 'var(--hm-1)'
 */
export function getSkillWarmthColor(taskCount: number): string {
  const level = WARMTH_MINIMUMS.findLastIndex((minimum) => taskCount >= minimum)
  return HEATMAP_LEVEL_TOKENS[level] ?? HEATMAP_LEVEL_TOKENS[0]
}
