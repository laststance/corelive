import { expect, test } from 'vitest'

import type { CategoryWithCount } from '@/server/schemas/category'

import { gatherExp } from './gatherExp'

/** A category as `category.list` answers with it. */
function makeCategory(
  id: number,
  name: string,
  completionCount: number,
  parentId: number | null = null,
): CategoryWithCount {
  const createdAt = new Date(Date.UTC(2026, 0, id))
  return {
    id,
    name,
    color: 'blue',
    parentId,
    isDefault: id === 1,
    userId: 1,
    completionCount,
    recordCount: completionCount,
    _count: { todos: 0 },
    createdAt,
    updatedAt: createdAt,
  }
}

/** The parts of the answer that a person sees. */
function read(groups: ReturnType<typeof gatherExp>): unknown[] {
  return groups.map(({ path, total, today, subcategories }) => [
    path,
    total,
    today,
    ...read(subcategories),
  ])
}

test('a category counts the lines of its subcategories, and so does today', () => {
  // Arrange
  const categories = [
    makeCategory(1, 'General', 136),
    makeCategory(2, 'Work', 86),
    makeCategory(3, 'Client site', 192, 2),
    makeCategory(4, 'Newsletter', 84, 2),
  ]

  // Act
  const groups = gatherExp(categories, [
    { id: 2, count: 1 },
    { id: 3, count: 2 },
  ])

  // Assert
  expect(read(groups)).toEqual([
    ['General', 136, 0],
    [
      'Work',
      362,
      3,
      ['Work / Client site', 192, 2],
      ['Work / Newsletter', 84, 0],
    ],
  ])
})

test('a line of today in a category that the list does not know yet changes no other number', () => {
  // Arrange
  const categories = [makeCategory(1, 'General', 4)]

  // Act
  const groups = gatherExp(categories, [{ id: 99, count: 5 }])

  // Assert
  expect(read(groups)).toEqual([['General', 4, 0]])
})

test('a line of today that is newer than the list waits for the next refresh, so today is never more than the total', () => {
  // Arrange
  const categories = [makeCategory(1, 'General', 0)]

  // Act
  const groups = gatherExp(categories, [{ id: 1, count: 1 }])

  // Assert
  expect(read(groups)).toEqual([['General', 0, 0]])
})

test('a subcategory whose parent was deleted meanwhile stays on the page', () => {
  // Arrange
  const categories = [
    makeCategory(1, 'General', 4),
    makeCategory(7, 'Garden', 12, 6),
  ]

  // Act
  const groups = gatherExp(categories)

  // Assert
  expect(read(groups)).toEqual([
    ['General', 4, 0],
    ['Garden', 12, 0],
  ])
})
