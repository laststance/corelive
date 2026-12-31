import type { SkillNode } from '@/server/schemas/skillTree'

import type { TodoId, TodoText } from './domain-types'
import type { OptimisticState } from './optimistic'

/** One line of a skill's task list. */
export interface AssignedTask {
  /** Stable list identity: the same before and after the assignment is saved. */
  id: string
  /**
   * Set once the task can go back to the unassigned list. Null while the assignment is still being
   * saved, because removing it first would be undone, and after the source task was deleted.
   */
  removableTodoId: TodoId | null
  text: TodoText
}

/**
 * Lists everything assigned to one skill by its saved title, newest first.
 *
 * {@link SkillTreeView} calls it for the open node. Assignments made a moment ago come first, before
 * the server has confirmed them, and ones just removed are already gone.
 * @param node - The skill with its saved assignments.
 * @param optimisticState - Current assignments during a request.
 * @param todoTextById - Titles for assignments that are not saved yet.
 * @returns The skill's tasks.
 * @example listAssignedTasks(node, state, titles) // => [{ id: 'assignment-7', removableTodoId: null, text: 'Fix login bug' }]
 */
export function listAssignedTasks(
  node: SkillNode,
  optimisticState: OptimisticState,
  todoTextById: ReadonlyMap<TodoId, TodoText>,
): AssignedTask[] {
  const currentTodoIds = new Set(
    (optimisticState.assignmentsByNode[node.id] ?? []).map(
      ({ todoId }) => todoId,
    ),
  )
  const savedAssignments = node.assignments
    .filter(({ todoId }) => todoId === null || currentTodoIds.has(todoId))
    .sort(
      (left, right) =>
        right.createdAt.getTime() - left.createdAt.getTime() ||
        right.id - left.id,
    )
  const savedTodoIds = new Set(savedAssignments.map(({ todoId }) => todoId))
  const newTasks = [...currentTodoIds]
    .filter((todoId) => !savedTodoIds.has(todoId))
    .reverse()
    .map((todoId) => ({
      id: `todo-${todoId}`,
      removableTodoId: null,
      text: todoTextById.get(todoId) ?? `Task #${todoId}`,
    }))
  const savedTasks = savedAssignments.map(({ id, todoId, todoText }) => ({
    id: todoId === null ? `assignment-${id}` : `todo-${todoId}`,
    removableTodoId: todoId,
    text: todoText,
  }))
  return [...newTasks, ...savedTasks]
}
