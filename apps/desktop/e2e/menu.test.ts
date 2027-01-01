import { readFileSync, writeFileSync } from 'node:fs'

import { expect } from 'vitest'

import { test } from './mac'

test('Undo and Redo in the Edit menu do what Command+Z and Shift+Command+Z do with a finished line', async ({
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
  await app.chooseMenu('Edit', 'Undo')
  await expect.poll(async () => app.note.inputValue()).toBe('Water the plants')
  await expect.poll(async () => app.readFinishedLines()).toEqual([])
  await app.closeDetails()

  // Act and assert: finished again
  await app.chooseMenu('Edit', 'Redo')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Water the plants')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Water the plants', category: 'General' }])
})

test('the File menu opens a text file and saves it', async ({ mac }) => {
  // Arrange
  const list = mac.document('list.txt')
  writeFileSync(list, 'Bread\n')
  const app = await mac.openCoreLive()

  // Act
  await app.chooseMenu('File', 'Open File…')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('Bread\n')
  await app.press('Meta+ArrowDown')
  await app.type('Milk')
  await app.chooseMenu('File', 'Save to File')

  // Assert
  await expect.poll(() => readFileSync(list, 'utf8')).toBe('Bread\nMilk')
})

test('the CoreLive menu opens Settings, and Quit keeps what was just typed', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()

  // Act and assert: Settings
  await app.chooseMenu('CoreLive', 'Settings...')
  const keepsOnTop = await app.findSwitch('Keep on top')
  await expect.poll(async () => keepsOnTop.isVisible()).toBe(true)

  // Act and assert: Quit
  await app.note.click()
  await app.type('Call the dentist')
  await app.chooseMenu('CoreLive', 'Quit CoreLive')
  await app.hasQuit()
  const again = await mac.openCoreLive()
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('Call the dentist')
})
