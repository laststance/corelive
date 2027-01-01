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
    .toEqual([{ words: 'Water the plants', category: 'General' }])
})

test('the same words finished twice are two finished lines', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()

  // Act
  await app.type('Drink a glass of water')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Drink a glass of water')
  await app.type('Drink a glass of water')
  await app.press('Meta+Enter')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Drink a glass of water\n- [x] Drink a glass of water')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([
      { words: 'Drink a glass of water', category: 'General' },
      { words: 'Drink a glass of water', category: 'General' },
    ])

  // Act: after a restart, one of them is taken back
  await app.quit()
  const again = await mac.openCoreLive()
  await again.takeBackInDetails('Drink a glass of water')

  // Assert
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('- [x] Drink a glass of water\nDrink a glass of water')
  await expect
    .poll(async () => again.readFinishedLines())
    .toEqual([{ words: 'Drink a glass of water', category: 'General' }])
})

test('Command+Z opens the finished line again, and Shift+Command+Z finishes it again', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')

  // Act and assert: open again
  await app.press('Meta+Z')
  await expect.poll(async () => app.note.inputValue()).toBe('Water the plants')
  await expect.poll(async () => app.readFinishedLines()).toEqual([])

  // Act and assert: finished again
  await app.closeDetails()
  await app.press('Shift+Meta+Z')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Water the plants', category: 'General' }])
})

test('Command+Z while the whole note is selected takes back a letter, and Undo in Details still opens the finished line', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')
  await app.type('Call Adam')
  await app.press('Shift+ArrowLeft')
  await app.press('Backspace')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants\nCall Ada')

  // Act
  await app.press('Meta+A')
  await app.press('Meta+Z')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants\nCall Adam')
  await app.takeBackInDetails('Water the plants')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Water the plants\nCall Adam')
  await expect.poll(async () => app.readFinishedLines()).toEqual([])
})

test('Undo in Details opens a finished line that was corrected with its new words, also after a restart', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Email the landlort')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Email the landlort')
  await app.type('Later')
  await app.press('ArrowUp')
  await app.press('Meta+ArrowRight')
  await app.press('Backspace')
  await app.type('d')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Email the landlord\nLater')
  await app.quit()

  // Act
  const again = await mac.openCoreLive()
  await expect
    .poll(async () => again.readFinishedLines())
    .toEqual([{ words: 'Email the landlort', category: 'General' }])
  await again.takeBackInDetails('Email the landlort')

  // Assert
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('Email the landlord\nLater')
  await expect.poll(async () => again.readFinishedLines()).toEqual([])
})

test('Undo in Details opens the line in its note, once, and leaves the other lines', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')
  await app.type('Call the dentist')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants\n- [x] Call the dentist')

  // Act
  await app.takeBackInDetails('Water the plants')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Water the plants\n- [x] Call the dentist')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Call the dentist', category: 'General' }])
})

test('words that follow Command+Enter at once stand on the next line', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')

  // Act: dictation and quick keys do not wait for the mark
  await app.press('Meta+Enter')
  await app.type('Call the dentist')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants\nCall the dentist')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Water the plants', category: 'General' }])
})
