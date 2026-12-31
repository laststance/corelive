import { expect, test } from 'vitest'

import type { SkillNode } from '@/server/schemas/skillTree'

import { buildSkillTreeCanvasData } from './buildSkillTreeCanvasData'
import { listAssignedTasks } from './listAssignedTasks'

test('unassigning a saved task preserves its text and counts the deleted task before the pool refetches', () => {
  // Arrange
  const node: SkillNode = {
    id: 1,
    skillTreeId: 1,
    name: 'APIs',
    description: null,
    icon: null,
    x: 0.5,
    y: 0.25,
    assignments: [
      {
        id: 10,
        nodeId: 1,
        todoId: 20,
        todoText: 'Document the API',
        createdAt: new Date('2026-09-01T00:00:00Z'),
      },
      {
        id: 11,
        nodeId: 1,
        todoId: null,
        todoText: 'A deleted original task',
        createdAt: new Date('2026-09-01T00:00:00Z'),
      },
    ],
  }

  // Act
  const display = buildSkillTreeCanvasData(
    { nodes: [node], edges: [] },
    [],
    { assignmentsByNode: { 1: [] }, unassignedTodoIds: [20] },
    20,
  )

  // Assert
  expect(display.poolTodos).toEqual([{ id: 20, text: 'Document the API' }])
  expect(display.activeTodoText).toBe('Document the API')
  expect(display.canvasNodes).toEqual([
    { id: 1, name: 'APIs', x: 0.5, y: 0.25, taskCount: 1 },
  ])
  expect(display.hasAnyCompletedTodos).toBe(true)
})

// Value: protects=a skill's list and count agree, deleted source tasks included;
// fails_when=saved titles are hidden or the newest is not first; no_claim=how source tasks get deleted.
test('a skill lists a new assignment first, then saved titles newest first, deleted source tasks included', () => {
  // Arrange
  const node: SkillNode = {
    id: 1,
    skillTreeId: 1,
    name: 'APIs',
    description: null,
    icon: null,
    x: 0.5,
    y: 0.25,
    assignments: [
      {
        id: 11,
        nodeId: 1,
        todoId: null,
        todoText: 'Older, source deleted',
        createdAt: new Date('2026-09-01T00:00:00Z'),
      },
      {
        id: 12,
        nodeId: 1,
        todoId: 21,
        todoText: 'Newer, still linked',
        createdAt: new Date('2026-09-02T00:00:00Z'),
      },
      {
        id: 13,
        nodeId: 1,
        todoId: 22,
        todoText: 'Just unassigned',
        createdAt: new Date('2026-09-03T00:00:00Z'),
      },
    ],
  }

  // Act — 22 was removed and 20 added a moment ago; the saved tree knows neither.
  const tasks = listAssignedTasks(
    node,
    {
      assignmentsByNode: { 1: [{ todoId: 21 }, { todoId: 20 }] },
      unassignedTodoIds: [22],
    },
    new Map([[20, 'Document the API']]),
  )

  // Assert
  expect(tasks).toEqual([
    { id: 'todo-20', removableTodoId: null, text: 'Document the API' },
    { id: 'todo-21', removableTodoId: 21, text: 'Newer, still linked' },
    {
      id: 'assignment-11',
      removableTodoId: null,
      text: 'Older, source deleted',
    },
  ])
})

test('an unloaded tree has no completed-task display', () => {
  // Arrange
  const state = { assignmentsByNode: {}, unassignedTodoIds: [] }

  // Act
  const display = buildSkillTreeCanvasData(undefined, undefined, state, null)

  // Assert
  expect(display.canvasNodes).toEqual([])
  expect(display.poolTodos).toEqual([])
  expect(display.hasAnyCompletedTodos).toBe(false)
})
