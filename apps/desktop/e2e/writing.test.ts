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
  // Without the checks of `quit`, which would give CoreLive time to save.
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()

  // Assert
  const again = await mac.openCoreLive()
  await expect.poll(async () => again.note.inputValue()).toBe(writing)
})

test('CoreLive ends when macOS asks it to, and every letter is there', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  const writing = 'Ask Ada for the photos of the garden'

  // Act
  await app.type(writing)
  app.askToEnd()
  await app.hasQuit()

  // Assert
  const again = await mac.openCoreLive()
  await expect.poll(async () => again.note.inputValue()).toBe(writing)
})

test.for([
  ['`kill`', 'SIGTERM'],
  ['Control+C', 'SIGINT'],
  ['closed Terminal window', 'SIGHUP'],
] as const)(
  'a second %s also waits for the writing, when the first one came while nothing could be saved',
  async ([, signal], { mac }) => {
    // Arrange
    const app = await mac.openCoreLive()
    await app.type('Call the dentist')
    await expect
      .poll(async () => app.status.innerText())
      .toContain('Saved on this Mac')
    mac.allowSaving(false)
    await app.type(' on Monday')

    // Act and assert: CoreLive stays open, because the last words are not saved
    app.askToEnd(signal)
    await expect
      .poll(async () => app.status.innerText())
      .toContain('Not saved on this Mac')

    // Act
    mac.allowSaving(true)
    app.askToEnd(signal)
    await app.hasQuit()

    // Assert
    const again = await mac.openCoreLive()
    await expect
      .poll(async () => again.note.inputValue())
      .toBe('Call the dentist on Monday')
  },
)

test('what CoreLive calls “Saved on this Mac” is there after a crash', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Call the dentist about Tuesday')
  await expect
    .poll(async () => app.status.innerText())
    .toContain('Saved on this Mac')

  // Act
  await app.crash()

  // Assert
  const again = await mac.openCoreLive()
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('Call the dentist about Tuesday')
})

test.for([0, 10, 30])(
  'a crash %i ms after a save has begun costs nothing that was saved before',
  async (milliseconds, { mac }) => {
    // Arrange
    const app = await mac.openCoreLive()
    await app.type('Water the plants')
    await app.press('Meta+Enter')
    await expect
      .poll(async () => app.note.inputValue())
      .toBe('- [x] Water the plants')
    await app.type('Call the dentist')
    await expect
      .poll(async () => app.status.innerText())
      .toContain('Saved on this Mac')

    // Act
    await app.crashWhileSaving(' on Monday', milliseconds)

    // Assert: some of the last words may be gone, and nothing else
    const second = await mac.openCoreLive()
    const text = await second.note.inputValue()
    expect(text).toContain('- [x] Water the plants\nCall the dentist')
    expect('- [x] Water the plants\nCall the dentist on Monday').toContain(text)
    await expect
      .poll(async () => second.readFinishedLines())
      .toEqual([{ words: 'Water the plants', category: 'General' }])
    await second.closeDetails()

    // Act: the same again, with the writing that came back
    await second.press('Meta+ArrowDown')
    await second.crashWhileSaving('\nBuy stamps', milliseconds)

    // Assert
    const third = await mac.openCoreLive()
    expect(await third.note.inputValue()).toMatch(
      /^- \[x\] Water the plants\nCall the dentist[ onMday]*(?:\n[Buy stamps]*)?$/,
    )
    await expect
      .poll(async () => third.readFinishedLines())
      .toEqual([{ words: 'Water the plants', category: 'General' }])
  },
)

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

// Value: protects=everything that is typed after a Japanese word whose end Chromium does not tell (#484); fails_when=CoreLive takes that word for open for ever, so that it saves nothing more, ⌘Return does nothing and ⌘Q does not quit; no_claim=how such a word comes to be, which only real keys of macOS can show.
test('after a word of an input method that never ends for the page, the note is saved, ⌘Return works, and CoreLive quits', async ({
  mac,
}) => {
  // Arrange: the events of a word that began while the page stood still. macOS has finished it, and no event says so.
  const app = await mac.openCoreLive()
  await app.type('Call Ada')
  await app.press('Enter')
  await app.compose(['あ', '明日'], null)

  // Act
  await app.press('Enter')
  await app.type('Buy tea')

  // Assert
  expect(await app.note.inputValue()).toBe('Call Ada\n明日\nBuy tea')
  await expect
    .poll(async () => app.status.innerText())
    .toContain('Saved on this Mac')

  // Act
  await app.press('Meta+Enter')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Call Ada\n明日\n- [x] Buy tea')
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()
  const again = await mac.openCoreLive()
  expect(await again.note.inputValue()).toBe('Call Ada\n明日\n- [x] Buy tea')
})

// Value: protects=a word that somebody still writes with an input method; fails_when=a key such as Shift ends it, so that its letters stand in the note twice; no_claim=the keys of a real input method, which the protocol of #484 has.
test('a word of an input method that is still open stays one word when Shift, Control, Option and Command are pressed, or a text is pasted', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Call Ada ')
  await app.compose(['あ', '明日'], null)

  // Act
  for (const key of ['Shift', 'Control', 'Alt', 'Meta']) await app.press(key)
  // What Chromium tells of a paste. A real one would read the pasteboard of whoever runs this test.
  await app.note.dispatchEvent('beforeinput', { inputType: 'insertFromPaste' })
  await app.compose(['明日の', '明日の朝'], '明日の朝')

  // Assert
  expect(await app.note.inputValue()).toBe('Call Ada 明日の朝')
})
