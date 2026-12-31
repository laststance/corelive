import { expect, test } from 'vitest'

import { pickUnusedCategoryColor } from './pickUnusedCategoryColor'

test('a new main category starts on green when General already uses blue', () => {
  // Arrange
  const categories = [{ color: 'blue' as const }]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('green')
})

test('a color a subcategory uses is not offered to a new main category', () => {
  // Arrange
  const categories = [{ color: 'blue' as const }, { color: 'green' as const }]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('amber')
})

test('a new main category falls back to blue once every color is taken', () => {
  // Arrange
  const categories = [
    { color: 'blue' as const },
    { color: 'green' as const },
    { color: 'amber' as const },
    { color: 'rose' as const },
    { color: 'violet' as const },
    { color: 'orange' as const },
  ]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('blue')
})

test('once every color is taken, a new main category gets the one that is used least', () => {
  // Arrange
  const categories = [
    { color: 'blue' as const },
    { color: 'blue' as const },
    { color: 'green' as const },
    { color: 'green' as const },
    { color: 'amber' as const },
    { color: 'rose' as const },
    { color: 'violet' as const },
    { color: 'orange' as const },
  ]

  // Act
  const color = pickUnusedCategoryColor(categories)

  // Assert
  expect(color).toBe('amber')
})
