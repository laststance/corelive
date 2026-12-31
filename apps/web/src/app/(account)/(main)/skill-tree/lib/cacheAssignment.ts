import type { QueryClient } from '@tanstack/react-query'

import { orpc } from '@/lib/orpc/client-query'
import type { SkillNode } from '@/server/schemas/skillTree'

/** One saved assignment, as the server returns it. */
type NodeAssignment = SkillNode['assignments'][number]

/**
 * Writes a confirmed assignment into both saved lists: under its skill, and out of the unassigned tasks.
 *
 * {@link SkillTreeView} calls it when the server accepts an assignment. The lists are read again
 * afterwards; if only one of those reads fails, the task would otherwise be in neither list.
 * @param queryClient - The client holding the page's lists.
 * @param assignment - The row the server saved.
 * @example cacheAssignment(queryClient, assignment)
 */
export function cacheAssignment(
  queryClient: QueryClient,
  assignment: NodeAssignment,
): void {
  queryClient.setQueryData(orpc.skillTree.getMyTree.queryKey(), (tree) =>
    tree === undefined
      ? tree
      : {
          ...tree,
          nodes: tree.nodes.map((node) => {
            // A task belongs to one skill, so it also leaves the one it was under before.
            const others = node.assignments.filter(
              ({ todoId }) => todoId !== assignment.todoId,
            )
            return {
              ...node,
              assignments:
                node.id === assignment.nodeId
                  ? [...others, assignment]
                  : others,
            }
          }),
        },
  )
  queryClient.setQueryData(
    orpc.skillTree.getUnassignedPool.queryKey(),
    (tasks) => tasks?.filter(({ id }) => id !== assignment.todoId),
  )
}

/**
 * Writes a confirmed removal into both saved lists: off its skill, and back to the unassigned tasks.
 *
 * {@link SkillTreeView} calls it when the server accepts a removal, for the same reason as
 * {@link cacheAssignment}. The task comes back at the top until the list is read again.
 * @param queryClient - The client holding the page's lists.
 * @param assignment - The row the server deleted.
 * @example cacheRemoval(queryClient, assignment)
 */
export function cacheRemoval(
  queryClient: QueryClient,
  assignment: NodeAssignment,
): void {
  const { todoId, todoText } = assignment
  // The server refuses to remove an assignment without a source task.
  if (todoId === null) return
  queryClient.setQueryData(orpc.skillTree.getMyTree.queryKey(), (tree) =>
    tree === undefined
      ? tree
      : {
          ...tree,
          nodes: tree.nodes.map((node) => ({
            ...node,
            assignments: node.assignments.filter(
              ({ id }) => id !== assignment.id,
            ),
          })),
        },
  )
  queryClient.setQueryData(
    orpc.skillTree.getUnassignedPool.queryKey(),
    (tasks) =>
      tasks === undefined || tasks.some(({ id }) => id === todoId)
        ? tasks
        : [{ id: todoId, text: todoText }, ...tasks],
  )
}
