import { randomUUID } from 'node:crypto'

import { expect } from 'vitest'

import { test } from './mac'

// Value: protects=the letters of somebody who writes while an AI agent works; fails_when=a window that the agent opens gets
// the keyboard, or the menu no longer brings it to the front; no_claim=the order of the windows on a real screen, which
// needs real keys in a virtual machine (Issue #405).
test('somebody who writes keeps the keyboard when an AI agent opens Settings', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water ')

  // Act
  const answer = await app.askAgent('open_settings')
  await app.type('the plants')

  // Assert
  await expect
    .poll(async () => app.readWindows())
    .toEqual({
      open: ['CoreLive — Settings', 'CoreLive — Write one thing'],
      inUse: 'CoreLive — Write one thing',
    })
  await expect.poll(async () => app.note.inputValue()).toBe('Water the plants')
  expect(answer).toMatchObject({ status: 'opening', place: 'behind' })

  // Act and assert: the person opens it, and it comes to the front
  await app.pressMenuKey('⌘,')
  await expect
    .poll(async () => (await app.readWindows()).inUse)
    .toBe('CoreLive — Settings')
})

test('an AI agent that asks for LiveEditor does not put the year away that somebody looks at', async ({
  mac,
}) => {
  // Arrange: when a person asks for LiveEditor, it goes back to the note
  const app = await mac.openCoreLive()
  await app.chooseMenu('View', 'Your Year')
  await expect.poll(async () => app.isYearOpen()).toBe(true)

  // Act
  const answer = await app.askAgent('open_live_editor')

  // Assert: once the second window is there, LiveEditor has had its time to answer the first request
  await app.askAgent('open_settings')
  await expect
    .poll(async () => (await app.readWindows()).open)
    .toEqual(['CoreLive — Settings', 'CoreLive — Write one thing'])
  expect(await app.isYearOpen()).toBe(true)
  expect(answer).toMatchObject({ status: 'already-open' })
})

// Value: protects=letters typed while an AI agent works; fails_when=its question turns the field off for a moment, as up to 0.40.0, or its line takes the place of letters that are not saved yet; no_claim=which line stands first.
test('no letter is lost while an AI agent reads the note and adds lines to it', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  const words = Array.from({ length: 60 }, (_, index) => `w${index}`).join(' ')

  // Act: a letter each 15 ms, and the agent meanwhile
  const typing = app.pressAndType(app.note, words, 0, 15)
  for (let line = 1; line <= 3; line++) {
    await app.askAgent('read_draft')
    await app.askAgent('append_unfinished_task', {
      operationId: randomUUID(),
      title: `Agent line ${line}`,
    })
  }
  await typing

  // Assert
  const lines = [words, 1, 2, 3].map((line) =>
    typeof line === 'string' ? line : `- [ ] Agent line ${line}`,
  )
  await expect
    .poll(async () => (await app.note.inputValue()).split('\n').sort())
    .toEqual(lines.sort())
})
