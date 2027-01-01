import { expect, test } from 'vitest'

import { getDayState } from './getDayState'

test.each([
  [0, 'rest day', 'Rest days are days too.'],
  [1, 'quiet day', 'One finished line. It counts.'],
  [2, 'good day', 'A few finished lines. Each one counts.'],
  [4, 'full day', 'Many finished lines in one day.'],
  [7, 'very full day', 'So much in one day.'],
])('a day with %i completions is called "%s"', (count, name, voice) => {
  // Act
  const state = getDayState(count)

  // Assert
  expect(state.name).toBe(name)
  expect(state.voice).toBe(voice)
})

test('today without a line is still open and no rest day', () => {
  // Act
  const state = getDayState(0, true)

  // Assert
  expect(state.name).toBe('still open')
  expect(state.voice).toBe('Nothing finished yet. The day is still open.')
})
