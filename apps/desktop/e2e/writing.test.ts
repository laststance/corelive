import { expect } from 'vitest'

import { test } from './mac'

test('every letter is there after CoreLive was quit right after typing', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  const writing =
    'Call the dentist about Tuesday and ask for a time after five o’clock'

  // Act
  await app.type(writing)
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()

  // Assert
  const again = await mac.openCoreLive()
  await expect.poll(async () => again.note.inputValue()).toBe(writing)
})

test('a crash in the middle of a save costs nothing that was saved before', async ({
  mac,
}) => {
  // Arrange
  const first = await mac.openCoreLive()
  await first.type('Water the plants')
  await first.press('Meta+Enter')
  await expect
    .poll(async () => first.note.inputValue())
    .toBe('- [x] Water the plants')
  await first.pressMenuKey('⌘Q')
  await first.hasQuit()
  let possible = ['- [x] Water the plants']

  // Act: each crash comes at another moment of the save
  for (const words of ['\nCall the dentist', ' on Monday', ' or Tuesday']) {
    const app = await mac.openCoreLive()
    const saved = await app.note.inputValue()
    expect(possible).toContain(saved)
    possible = [saved, saved + words]
    await app.press('Meta+ArrowDown')
    await app.type(words)
    await app.crashWhileSaving()
  }

  // Assert: the words of the last save may be gone, and nothing else
  const last = await mac.openCoreLive()
  expect(possible).toContain(await last.note.inputValue())
  await expect
    .poll(async () => last.readFinishedLines())
    .toEqual([{ words: 'Water the plants', category: 'General' }])
})

test('a word from a Japanese input method is whole in the finished line', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()

  // Act
  await app.compose(
    ['ｓ', 'せ', 'せいｋ', 'せいきゅうしょ', '請求書'],
    '請求書',
  )
  await app.compose(['ｗ', 'を'], 'を')
  await app.compose(['ｏ', 'おく', 'おくる', '送る'], '送る')
  await app.press('Meta+Enter')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] 請求書を送る')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: '請求書を送る', category: 'General' }])
})
