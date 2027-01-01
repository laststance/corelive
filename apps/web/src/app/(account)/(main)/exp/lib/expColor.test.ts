import { expect, test } from 'vitest'

import { EXP_STEPS, getExpColor } from './expColor'

test('the circle of a category changes its color at 1, 20, 100 and 300 finished lines', () => {
  // Act
  const colors = [0, 1, 19, 20, 99, 100, 299, 300, 10_000].map(getExpColor)

  // Assert
  expect(colors).toEqual([
    'var(--hm-0)',
    'var(--hm-1)',
    'var(--hm-1)',
    'var(--hm-2)',
    'var(--hm-2)',
    'var(--hm-3)',
    'var(--hm-3)',
    'var(--hm-4)',
    'var(--hm-4)',
  ])
})

test('the key names the same numbers', () => {
  // Act
  const labels = EXP_STEPS.map(({ label }) => label)

  // Assert
  expect(labels).toEqual(['0', '1–19', '20–99', '100–299', '300+'])
})
