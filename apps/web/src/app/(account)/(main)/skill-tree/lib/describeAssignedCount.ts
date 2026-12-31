import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'

/**
 * Says how much a skill holds, in the same words for the node and its popover.
 * @param taskCount - Finished lines in the skill, old web tasks included.
 * @returns A short phrase without a target or a level.
 * @example describeAssignedCount(12) // => '12 finished lines'
 */
export function describeAssignedCount(taskCount: number): string {
  if (taskCount === 0) return 'No finished line yet'
  return describeDayCount(taskCount)
}
