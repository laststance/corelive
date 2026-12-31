import type { QueryClient } from '@tanstack/react-query'

import { orpc } from '@/lib/orpc/client-query'
import type { SkillNode } from '@/server/schemas/skillTree'

import type { TodoId } from './domain-types'
import { getCompletedId, getSourceKey } from './lineKey'

/** One saved assignment, as the server returns it. */
type NodeAssignment = SkillNode['assignments'][number]

/**
 * Shows assignments that the server has confirmed, without waiting for the lists to be read again.
 *
 * {@link SkillTreeView} calls it after lines were added or moved. A failed read afterwards then still
 * leaves the page as the server has it. An entry stands in one skill, so it leaves the one before.
 * @param queryClient - Holds the tree and the lists without a skill.
 * @param assignments - Answers of the server, all of them at once: a tree can hold thousands.
 * @param formerIds - Numbers that the entries had before; a moved one gets a new number.
 * @example cacheAssignments(queryClient, [assignment])
 */
export function cacheAssignments(
  queryClient: QueryClient,
  assignments: readonly NodeAssignment[],
  formerIds: readonly number[] = [],
): void {
  if (assignments.length === 0 && formerIds.length === 0) return
  const ids = new Set([...assignments.map(({ id }) => id), ...formerIds])
  const keys = new Set(
    assignments.map(getSourceKey).filter((key) => key !== null),
  )
  const isReplaced = (assignment: NodeAssignment): boolean => {
    const key = getSourceKey(assignment)
    return ids.has(assignment.id) || (key !== null && keys.has(key))
  }

  queryClient.setQueryData(orpc.skillTree.getMyTree.queryKey(), (tree) => {
    if (tree === undefined) return tree
    // An answer about a move does not say again when the line was finished.
    const known = new Map(
      tree.nodes
        .flatMap((node) => node.assignments.filter(isReplaced))
        .map((assignment) => [
          getSourceKey(assignment),
          assignment.completedAt,
        ]),
    )
    return {
      ...tree,
      nodes: tree.nodes.map((node) => ({
        ...node,
        assignments: [
          ...node.assignments.filter((assignment) => !isReplaced(assignment)),
          ...assignments
            .filter(({ nodeId }) => nodeId === node.id)
            .map((assignment) => ({
              ...assignment,
              completedAt:
                assignment.completedAt ?? known.get(getSourceKey(assignment)),
            })),
        ],
      })),
    }
  })
  dropFromLists(queryClient, keys)
}

/** Takes entries that have a skill now out of both lists without one.
 * @example dropFromLists(queryClient, new Set([-42]))
 */
function dropFromLists(
  queryClient: QueryClient,
  keys: ReadonlySet<TodoId>,
): void {
  queryClient.setQueryData(
    orpc.skillTree.getUnassignedPool.queryKey(),
    (tasks) => tasks?.filter(({ id }) => !keys.has(id)),
  )
  const lineIds = new Set([...keys].map(getCompletedId))
  queryClient.setQueriesData<{
    pages: { lines: { id: number }[]; total: number }[]
  }>({ queryKey: orpc.skillTree.listUnsortedLines.key() }, (list) => {
    if (!list) return list
    const count = list.pages
      .flatMap(({ lines }) => lines)
      .filter(({ id }) => lineIds.has(id)).length
    return {
      ...list,
      pages: list.pages.map((page) => ({
        ...page,
        lines: page.lines.filter(({ id }) => !lineIds.has(id)),
        total: Math.max(page.total - count, 0),
      })),
    }
  })
}

/**
 * Shows that assignments are gone, without waiting for the lists to be read again.
 *
 * {@link SkillTreeView} calls it after entries were taken out. An old web task is put back into its list
 * at once; a line from the Mac comes back with the next read, which knows its place.
 * @param queryClient - Holds the tree and the list of old tasks.
 * @param assignments - What the server removed.
 * @example cacheRemovals(queryClient, [assignment])
 */
export function cacheRemovals(
  queryClient: QueryClient,
  assignments: readonly Pick<NodeAssignment, 'id' | 'todoId' | 'todoText'>[],
): void {
  const ids = new Set(assignments.map(({ id }) => id))
  queryClient.setQueryData(orpc.skillTree.getMyTree.queryKey(), (tree) =>
    tree === undefined
      ? tree
      : {
          ...tree,
          nodes: tree.nodes.map((node) => ({
            ...node,
            assignments: node.assignments.filter(({ id }) => !ids.has(id)),
          })),
        },
  )
  queryClient.setQueryData(
    orpc.skillTree.getUnassignedPool.queryKey(),
    (tasks) => {
      if (tasks === undefined) return tasks
      const known = new Set(tasks.map(({ id }) => id))
      return [
        ...assignments.flatMap(({ todoId, todoText }) =>
          todoId === null || todoId < 0 || known.has(todoId)
            ? []
            : [{ id: todoId, text: todoText }],
        ),
        ...tasks,
      ]
    },
  )
}
