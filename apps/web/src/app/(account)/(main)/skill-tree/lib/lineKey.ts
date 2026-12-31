import type { SkillNode } from '@/server/schemas/skillTree'

import type { TodoId } from './domain-types'

type AssignmentSource = Pick<
  SkillNode['assignments'][number],
  'todoId' | 'completedId'
>

/**
 * Gives a finished line from the Mac a key that no old web task has: its own id, negative.
 *
 * Lines and tasks are two tables with ids that overlap. The page moves both in one list, so each needs
 * one number that stands for it alone. Only this file knows the sign.
 * @example toLineKey(42) // => -42
 */
export function toLineKey(completedId: number): TodoId {
  return -completedId
}

/** Reads the line behind a key.
 * @returns The id of the finished line, or null for an old web task.
 * @example getCompletedId(-42) // => 42
 */
export function getCompletedId(key: TodoId): number | null {
  return key < 0 ? -key : null
}

/** Finds the key of what stands behind an assignment.
 * @returns The key, or null when the task is gone.
 * @example getSourceKey({ todoId: null, completedId: 42 }) // => -42
 */
export function getSourceKey({
  todoId,
  completedId,
}: AssignmentSource): TodoId | null {
  if (todoId !== null) return todoId
  return typeof completedId === 'number' ? toLineKey(completedId) : null
}

/**
 * Gives every assignment of a tree the key of its source, as the page needs it.
 * {@link useSkillTreeQueries} selects the answer of the server with it.
 * @example withSourceKeys(tree).nodes[0].assignments[0].todoId // => -42
 */
export function withSourceKeys<Tree extends { nodes: SkillNode[] }>(
  tree: Tree,
): Tree {
  return {
    ...tree,
    nodes: tree.nodes.map((node) => ({
      ...node,
      assignments: node.assignments.map((assignment) => ({
        ...assignment,
        todoId: getSourceKey(assignment),
      })),
    })),
  }
}
