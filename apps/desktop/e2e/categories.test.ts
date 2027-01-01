import { expect } from 'vitest'

import { test } from './mac'

test('the writing and the finished lines of a deleted category move to the one that takes over', async ({
  mac,
}) => {
  // Arrange: a category that takes over, and one with an open and a finished line
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.createCategory('Home')
  await expect.poll(async () => app.category.innerText()).toBe('Home')
  await expect.poll(async () => app.note.inputValue()).toBe('')
  await app.type('Buy stamps')
  await app.createCategory('Work')
  await expect.poll(async () => app.category.innerText()).toBe('Work')
  await app.type('Reply to Ada')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Reply to Ada')
  await app.type('Write the report')

  // Act and assert: the new name is there, and nothing in the note changed
  await app.renameCategory('Work', 'Office')
  await expect.poll(async () => app.category.innerText()).toBe('Office')
  expect(await app.readCategories()).toEqual(['General', 'Home', 'Office'])
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Reply to Ada\nWrite the report')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Reply to Ada', category: 'Office' }])
  await app.closeDetails()

  // Act and assert: Home has everything after the deletion, with an empty line between the two notes
  await app.deleteCategory('Office', 'Home')
  await expect.poll(async () => app.category.innerText()).toBe('Home')
  expect(await app.readCategories()).toEqual(['General', 'Home'])
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Buy stamps\n\n- [x] Reply to Ada\nWrite the report')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Reply to Ada', category: 'Home' }])

  // Assert: the third category is as it was
  await app.closeDetails()
  await app.openCategory('General')
  await expect.poll(async () => app.note.inputValue()).toBe('Water the plants')
})

test('Settings makes a category without leaving the open note, and Undo brings a deleted one back whole', async ({
  mac,
}) => {
  // Arrange: a category with writing, and another one open in LiveEditor
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.createCategory('Home')
  await expect.poll(async () => app.category.innerText()).toBe('Home')
  await app.type('Buy stamps')
  await app.openCategory('General')
  await app.pressMenuKey('⌘,')
  const settings = await app.findSettings()
  const press = async (name: string): Promise<void> =>
    settings.getByRole('button', { name, exact: true }).click()

  // Act and assert: LiveEditor stays at its note
  await press('Categories')
  await press('New category')
  await settings.getByLabel('Name').fill('Garden')
  await press('Create')
  await settings.getByText('“Garden” is there.').waitFor()
  expect(await app.category.innerText()).toBe('General')
  expect(await app.note.inputValue()).toBe('Water the plants')

  // Act and assert: Undo leaves everything as it was
  const deleteHome = async (): Promise<void> => {
    await press('Edit Home')
    await settings
      .getByLabel('Move its writing to, then delete')
      .selectOption('Garden')
    await press('Delete category')
    await settings.getByText('“Home” was deleted.').waitFor()
  }
  await deleteHome()
  await press('Undo')
  await settings.getByRole('button', { name: 'Edit Home' }).waitFor()
  expect(await app.readCategories()).toEqual(['General', 'Home', 'Garden'])

  // Act and assert: without Undo, another section makes the deletion final, and no writing is lost
  await deleteHome()
  await press('Account')
  await expect
    .poll(async () => app.readCategories())
    .toEqual(['General', 'Garden'])
  await app.openCategory('Garden')
  await expect.poll(async () => app.note.inputValue()).toBe('Buy stamps')
})

test('the category menu takes every letter when it opens again while it closes', async ({
  mac,
}) => {
  // Arrange: two categories, and the open menu
  const app = await mac.openCoreLive()
  await app.createCategory('Work')
  await expect.poll(async () => app.category.innerText()).toBe('Work')
  const search = app.category
    .page()
    .getByRole('combobox', { name: 'Search categories' })
  await app.category.click()
  await search.waitFor()

  // Act: the first press closes it, and the second one comes while it still fades out
  await app.category.dblclick()
  await app.type('gen')

  // Assert
  await expect.poll(async () => search.inputValue()).toBe('gen')

  // Act and assert: Escape gives the keyboard back to the button, which opens the menu again
  await app.press('Escape')
  await search.waitFor({ state: 'detached' })
  await expect
    .poll(async () =>
      app.category.evaluate((button) => button === document.activeElement),
    )
    .toBe(true)
  await app.press('Enter')
  await app.type('gen')
  await app.press('Enter')
  await expect.poll(async () => app.category.innerText()).toBe('General')
})
