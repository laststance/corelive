import { expect } from 'vitest'

import { test } from './mac'

test('the writing and the finished lines of a deleted category move to the one that takes over', async ({
  mac,
}) => {
  // Arrange: a note in General, and a category with an open and a finished line
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.createCategory('Work')
  await expect.poll(async () => app.category.innerText()).toBe('Work')
  await expect.poll(async () => app.note.inputValue()).toBe('')
  await app.type('Reply to Ada')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Reply to Ada')
  await app.type('Write the report')

  // Act and assert: the new name is there, and nothing in the note changed
  await app.renameCategory('Work', 'Office')
  await expect.poll(async () => app.category.innerText()).toBe('Office')
  expect(await app.readCategories()).toEqual(['General', 'Office'])
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Reply to Ada\nWrite the report')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Reply to Ada', category: 'Office' }])
  await app.closeDetails()

  // Act and assert: General has everything after the deletion, with an empty line between the two notes
  await app.deleteCategory('Office', 'General')
  await expect.poll(async () => app.category.innerText()).toBe('General')
  expect(await app.readCategories()).toEqual(['General'])
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Water the plants\n\n- [x] Reply to Ada\nWrite the report')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Reply to Ada', category: 'General' }])
})
