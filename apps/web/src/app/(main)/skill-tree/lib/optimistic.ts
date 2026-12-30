import type { SkillNode } from '@/server/schemas/skillTree'

import type { SkillNodeId, TodoId } from './domain-types'

/**
 * A minimal assignment row in the optimistic reducer state.
 */
interface OptimisticAssignment {
  todoId: TodoId
}

/**
 * Server skill-node slice required to construct optimistic assignment state.
 */
type SkillNodeWithAssignments = Pick<SkillNode, 'id' | 'assignments'>

/**
 * A lightweight snapshot of assignment state used by the optimistic reducer.
 * Holds only the derived data the UI needs: per-node assignments and the
 * unassigned pool. Not persisted — rebuilt from server state on each query.
 */
export interface OptimisticState {
  assignmentsByNode: Record<SkillNodeId, OptimisticAssignment[]>
  unassignedTodoIds: TodoId[]
}

type OptimisticAction =
  | { type: 'assign'; nodeId: SkillNodeId; todoId: TodoId }
  | { type: 'unassign'; nodeId: SkillNodeId; todoId: TodoId }

/**
 * Pure reducer for optimistic drag-and-drop assignments.
 * Called from `useOptimistic`'s reducer argument. Never mutates the input.
 * @param state - The current optimistic snapshot.
 * @param action - The assign or unassign event.
 * @returns
 * - The same `state` reference when the action is a no-op (idempotent assign
 *   or unassign). This lets `useOptimistic` skip re-renders via `Object.is`.
 * - A new state object with the assign/unassign applied otherwise.
 * @example
 * // Happy path — new state
 * const next = applyAssignment(state, { type: 'assign', nodeId: 2, todoId: 100 })
 * // No-op — same reference returned
 * applyAssignment(state, { type: 'assign', nodeId: 2, todoId: 100 }) === state // true
 */
export function applyAssignment(
  state: OptimisticState,
  action: OptimisticAction,
): OptimisticState {
  if (action.type === 'assign') {
    const existing = state.assignmentsByNode[action.nodeId] ?? []
    const unassignedTodoIds = state.unassignedTodoIds.filter(
      (id) => id !== action.todoId,
    )
    // The tree can refresh before the task list; the task must not show in both meanwhile.
    if (existing.some((a) => a.todoId === action.todoId)) {
      return { ...state, unassignedTodoIds }
    }
    return {
      assignmentsByNode: {
        ...state.assignmentsByNode,
        [action.nodeId]: [...existing, { todoId: action.todoId }],
      },
      unassignedTodoIds,
    }
  }

  // unassign
  const existing = state.assignmentsByNode[action.nodeId] ?? []
  // The refreshed tree may have dropped the assignment already; the list still needs its task back.
  return {
    assignmentsByNode: {
      ...state.assignmentsByNode,
      [action.nodeId]: existing.filter((a) => a.todoId !== action.todoId),
    },
    unassignedTodoIds: state.unassignedTodoIds.includes(action.todoId)
      ? state.unassignedTodoIds
      : [...state.unassignedTodoIds, action.todoId],
  }
}

/**
 * Builds an OptimisticState snapshot from a server-fetched SkillTree and pool.
 *
 * Orphaned assignments (rows with `todoId === null` because the source Todo
 * was deleted via clearCompleted) are intentionally dropped from the
 * optimistic state. They can't be dragged/unassigned — they're frozen XP
 * receipts. SkillTreeView adds their count back when computing canvas XP, so
 * users still see the XP they earned.
 *
 * @param nodes - Array of SkillNode objects with `assignments` included.
 *   `assignments[i].todoId` may be `null` for orphaned rows; those are
 *   filtered out.
 * @param poolTodoIds - IDs of completed Todos not yet assigned.
 * @returns Initial state for `useOptimistic`.
 * @example
 * const state = buildInitialState(skillTree.nodes, poolTodoIds)
 */
export function buildInitialState(
  nodes: SkillNodeWithAssignments[],
  poolTodoIds: TodoId[],
): OptimisticState {
  const assignmentsByNode: Record<SkillNodeId, OptimisticAssignment[]> = {}
  for (const node of nodes) {
    assignmentsByNode[node.id] = node.assignments
      .filter(
        (a): a is SkillNode['assignments'][number] & { todoId: TodoId } =>
          a.todoId !== null,
      )
      .map((a) => ({ todoId: a.todoId }))
  }
  return { assignmentsByNode, unassignedTodoIds: poolTodoIds }
}
