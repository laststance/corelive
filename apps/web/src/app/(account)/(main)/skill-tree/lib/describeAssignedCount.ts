/**
 * Says how many tasks a skill holds, in the same words for the node and its popover.
 * @param taskCount - Tasks assigned to the skill.
 * @returns A short phrase without a target or a level.
 * @example describeAssignedCount(12) // => '12 tasks assigned'
 */
export function describeAssignedCount(taskCount: number): string {
  if (taskCount === 0) return 'No tasks assigned yet'
  return `${taskCount} task${taskCount === 1 ? '' : 's'} assigned`
}
