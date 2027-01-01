import { readFileSync, writeFileSync } from 'node:fs'

import { expect } from 'vitest'

import { test } from './mac'

test('a text file keeps its Windows line endings when it is opened, changed and saved', async ({
  mac,
}) => {
  // Arrange
  const list = mac.document('list.txt')
  writeFileSync(list, 'Bread\r\nMilk\r\n')
  const app = await mac.openCoreLive()

  // Act
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('Bread\nMilk\n')
  await app.press('Meta+ArrowDown')
  await app.type('Butter')
  await app.pressMenuKey('⌘S')

  // Assert
  await expect
    .poll(() => readFileSync(list, 'utf8'))
    .toBe('Bread\r\nMilk\r\nButter')
})

test('CoreLive asks before it writes over a file that another app changed, and neither text is lost', async ({
  mac,
}) => {
  // Arrange
  const list = mac.document('list.txt')
  writeFileSync(list, 'Bread\n')
  const app = await mac.openCoreLive()
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('Bread\n')
  await app.press('Meta+ArrowDown')
  await app.type('Milk from CoreLive')
  writeFileSync(list, 'Bread\nTea from another app\n')

  // Act and assert: Cancel leaves both as they are
  await app.pressMenuKey('⌘S')
  expect(await app.readDialog()).toMatchObject({
    message: '“list.txt” was changed by another app.',
    buttons: ['Replace the File', 'Load the File', 'Cancel'],
  })
  await app.answerDialog('Cancel')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Bread\nMilk from CoreLive')
  expect(readFileSync(list, 'utf8')).toBe('Bread\nTea from another app\n')

  // Act and assert: the text of the file comes in, and the note is kept in Details
  await app.pressMenuKey('⌘S')
  await app.answerDialog('Load the File')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Bread\nTea from another app\n')
  expect(readFileSync(list, 'utf8')).toBe('Bread\nTea from another app\n')
  await expect
    .poll(async () => app.readRecoveryCopies())
    .toEqual([expect.stringContaining('Bread\nMilk from CoreLive')])
})

test('every line stays when another app changes the order of a file and somebody writes on', async ({
  mac,
}) => {
  // Arrange
  const list = mac.document('list.txt')
  writeFileSync(list, 'A\nB\nX\nC\nD')
  const app = await mac.openCoreLive()
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('A\nB\nX\nC\nD')
  writeFileSync(list, 'X\nC\nA\nX\nD\nB')
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('X\nC\nA\nX\nD\nB')

  // Act
  await app.press('Meta+ArrowDown')
  await app.type('!')
  await app.pressMenuKey('⌘S')

  // Assert
  await expect.poll(() => readFileSync(list, 'utf8')).toBe('X\nC\nA\nX\nD\nB!')
  expect(await app.note.inputValue()).toBe('X\nC\nA\nX\nD\nB!')
})
