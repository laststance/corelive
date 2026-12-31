import { describe, expect, test } from 'vitest'

import { applyAssignment, type OptimisticState } from './optimistic'

const baseState: OptimisticState = {
  // node 1 has 2 assignments, node 2 is empty
  assignmentsByNode: {
    1: [{ todoId: 100 }, { todoId: 101 }],
    2: [],
  },
  unassignedTodoIds: [200, 201, 202],
}

describe('applyAssignment', () => {
  test('assigns a todo from the pool to a node', () => {
    const next = applyAssignment(baseState, {
      type: 'assign',
      nodeId: 2,
      todoId: 200,
    })
    expect(next.assignmentsByNode[2]).toEqual([{ todoId: 200 }])
    expect(next.unassignedTodoIds).toEqual([201, 202])
  })

  test('is a no-op if the todo is already assigned to that node', () => {
    const next = applyAssignment(baseState, {
      type: 'assign',
      nodeId: 1,
      todoId: 100,
    })
    expect(next.assignmentsByNode[1]).toEqual([
      { todoId: 100 },
      { todoId: 101 },
    ])
    expect(next.unassignedTodoIds).toEqual([200, 201, 202])
  })

  test('an assigned todo leaves the list even when the tree was refreshed before the list', () => {
    // Arrange — the tree already holds 200, the older list still shows it.
    const treeRefreshedFirst: OptimisticState = {
      assignmentsByNode: { 2: [{ todoId: 200 }] },
      unassignedTodoIds: [200, 201],
    }

    // Act
    const next = applyAssignment(treeRefreshedFirst, {
      type: 'assign',
      nodeId: 2,
      todoId: 200,
    })

    // Assert
    expect(next.assignmentsByNode[2]).toEqual([{ todoId: 200 }])
    expect(next.unassignedTodoIds).toEqual([201])
  })

  test('unassigns a todo, returning it to the pool', () => {
    const next = applyAssignment(baseState, {
      type: 'unassign',
      nodeId: 1,
      todoId: 100,
    })
    expect(next.assignmentsByNode[1]).toEqual([{ todoId: 101 }])
    expect(next.unassignedTodoIds).toContain(100)
  })

  test('an unassigned todo is back in the list even when the tree was refreshed before the list', () => {
    // Arrange — the tree has already dropped 999, the older list does not have it yet.
    const treeRefreshedFirst: OptimisticState = {
      assignmentsByNode: { 1: [{ todoId: 100 }] },
      unassignedTodoIds: [200],
    }

    // Act
    const next = applyAssignment(treeRefreshedFirst, {
      type: 'unassign',
      nodeId: 1,
      todoId: 999,
    })

    // Assert
    expect(next.assignmentsByNode[1]).toEqual([{ todoId: 100 }])
    expect(next.unassignedTodoIds).toEqual([200, 999])
  })

  test('does not mutate the input state', () => {
    const snapshot = JSON.parse(JSON.stringify(baseState)) as OptimisticState
    applyAssignment(baseState, { type: 'assign', nodeId: 2, todoId: 200 })
    expect(baseState).toEqual(snapshot)
  })
})
