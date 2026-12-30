import type { SkillNode } from '@/server/schemas/skillTree'

import type { TodoId, TodoText } from './domain-types'
import type { OptimisticState } from './optimistic'

/** One line of a skill's task list. */
export interface AssignedTask {
  /** Stable list identity; a just-made assignment has no saved id yet. */
  id: string
  /** Null once the source task was deleted: the title stays, but it cannot go back to the list. */
  todoId: TodoId | null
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
 * @example listAssignedTasks(node, state, titles) // => [{ id: 'saved-7', todoId: null, text: 'Fix login bug' }]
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
  const savedTasks = node.assignments
    .filter(({ todoId }) => todoId === null || currentTodoIds.has(todoId))
    .sort(
      (left, right) =>
        right.createdAt.getTime() - left.createdAt.getTime() ||
        right.id - left.id,
    )
    .map(({ id, todoId, todoText }) => ({
      id: `saved-${id}`,
      todoId,
      text: todoText,
    }))
  const savedTodoIds = new Set(savedTasks.map(({ todoId }) => todoId))
  const newTasks = [...currentTodoIds]
    .filter((todoId) => !savedTodoIds.has(todoId))
    .reverse()
    .map((todoId) => ({
      id: `new-${todoId}`,
      todoId,
      text: todoTextById.get(todoId) ?? `Task #${todoId}`,
    }))
  return [...newTasks, ...savedTasks]
}
