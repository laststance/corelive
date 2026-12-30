import { expect, test } from 'vitest'

import { pickUnusedCategoryColor } from './pickUnusedCategoryColor'

test('a new main category starts on green when General already uses blue', () => {
  // Arrange
  const categories = [{ color: 'blue' as const, parentId: null }]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('green')
})

test('a color used only by a subcategory is still offered to a new main category', () => {
  // Arrange
  const categories = [
    { color: 'blue' as const, parentId: null },
    { color: 'green' as const, parentId: 1 },
  ]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('green')
})

test('a new main category falls back to blue once every color is taken', () => {
  // Arrange
  const categories = [
    { color: 'blue' as const, parentId: null },
    { color: 'green' as const, parentId: null },
    { color: 'amber' as const, parentId: null },
    { color: 'rose' as const, parentId: null },
    { color: 'violet' as const, parentId: null },
    { color: 'orange' as const, parentId: null },
  ]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('blue')
})
