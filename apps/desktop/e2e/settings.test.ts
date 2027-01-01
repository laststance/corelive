import { expect } from 'vitest'

import { test } from './mac'

test('LiveEditor follows “Clear finished lines” at once and after a restart', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Buy stamps\nWater the plants')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')

  // Act
  await app.pressMenuKey('⌘,')
  const clears = await app.findSwitch('Clear finished lines')
  await expect.poll(async () => clears.isChecked()).toBe(false)
  await clears.click()
  await expect.poll(async () => clears.isChecked()).toBe(true)

  // Assert: a line that is finished now leaves the note, and Details keeps it
  await app.note.click()
  await app.press('Meta+ArrowDown')
  await app.type('\nCall the dentist')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([
      { words: 'Call the dentist', category: 'General' },
      { words: 'Water the plants', category: 'General' },
    ])

  // Act and assert: the same after a restart
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()
  const again = await mac.openCoreLive()
  await again.press('Meta+ArrowDown')
  await again.type('\nPay the rent')
  await again.press('Meta+Enter')
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')
  await expect
    .poll(async () => again.readFinishedLines())
    .toEqual([
      { words: 'Pay the rent', category: 'General' },
      { words: 'Call the dentist', category: 'General' },
      { words: 'Water the plants', category: 'General' },
    ])
})
