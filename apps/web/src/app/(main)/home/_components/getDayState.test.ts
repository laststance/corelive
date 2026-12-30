import { expect, test } from 'vitest'

import { getDayState } from './getDayState'

test.each([
  [0, 'rest day', 'Rest days are days too. The cathedral keeps the light on.'],
  [1, 'started', 'One thing landed. That counts.'],
  [2, 'good day', 'A productive rhythm — solid showing.'],
  [4, 'full day', 'The day kept its rhythm — quietly full.'],
  [7, 'cathedral lit', "The day held everything. That's not a fluke."],
])('a day with %i completions is called "%s"', (count, name, voice) => {
  // Act
  const state = getDayState(count)

  // Assert
  expect(state.name).toBe(name)
  expect(state.voice).toBe(voice)
})
