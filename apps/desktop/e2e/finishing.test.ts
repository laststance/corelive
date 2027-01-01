import { expect } from 'vitest'

import { test } from './mac'

test('Command+Enter finishes a line: it stays in the note with its mark, and Details lists it', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')

  // Act
  await app.press('Meta+Enter')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual(['Water the plants'])
})
