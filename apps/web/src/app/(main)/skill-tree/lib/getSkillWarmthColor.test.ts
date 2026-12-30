import { expect, test } from 'vitest'

import { getSkillWarmthColor } from './getSkillWarmthColor'

// Value: protects=the first assigned task and each later step change the node's color;
// fails_when=an edge moves; no_claim=how each theme paints the tokens.
// Arrange
test.each([
  [0, 'var(--hm-0)'],
  [1, 'var(--hm-1)'],
  [14, 'var(--hm-1)'],
  [15, 'var(--hm-2)'],
  [30, 'var(--hm-3)'],
  [49, 'var(--hm-3)'],
  [50, 'var(--hm-4)'],
  [200, 'var(--hm-4)'],
])('a skill with %i tasks is painted %s', (taskCount, color) => {
  // Act
  const painted = getSkillWarmthColor(taskCount)

  // Assert
  expect(painted).toBe(color)
})
