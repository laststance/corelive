import { expect } from 'vitest'

import { openConnected, test } from './connected'

test('the Mac follows a category that the website renames, moves and deletes, also when it is taken back, and keeps the writing', async ({
  person,
  mac,
}) => {
  // Arrange: a category from the website, with a finished and an open line on the Mac
  await person.api.category.create({ name: 'Flat', color: 'green' })
  await person.api.category.create({ name: 'Kitchen', color: 'blue' })
  const app = await openConnected(mac, person)
  await app.startWriting()
  await expect
    .poll(async () => app.readCategories())
    .toEqual(['General', 'Flat', 'Kitchen'])
  await app.openCategory('Kitchen')
  await expect.poll(async () => app.category.innerText()).toBe('Kitchen')
  await app.startWriting()
  await app.type('Repair the tap')
  await app.press('Meta+Enter')
  await app.press('Enter')
  await app.type('Buy a lamp')
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual([expect.stringMatching(/^Repair the tap · Kitchen · /)])
  /** Comes back to LiveEditor, and reads the categories, the open note, and where the finished line is now. */
  const look = async (): Promise<object> => {
    await app.comeBack()
    const categories = await app.readCategories()
    const note = await app.note.inputValue()
    const onMac = await app.readFinishedLines()
    await app.closeDetails()
    return {
      categories,
      note,
      onMac,
      onWebsite: await dashboard.readNews('Today'),
    }
  }
  /** What {@link look} finds when nothing is lost. */
  const expected = (
    categories: string[],
    onMac: string,
    onWebsite = onMac,
  ): object => ({
    categories,
    note: '- [x] Repair the tap\nBuy a lamp',
    onMac: [{ words: 'Repair the tap', category: onMac }],
    onWebsite: [expect.stringContaining(`Repair the tap · ${onWebsite} · `)],
  })

  // Act and assert: another name
  await dashboard.editCategory('Kitchen')
  await dashboard.page.getByRole('textbox', { name: 'Name' }).fill('Bath')
  await dashboard.saveCategory()
  await expect.poll(look).toEqual(expected(['General', 'Flat', 'Bath'], 'Bath'))
  await dashboard.undo('Bath is called Kitchen again.')
  await expect
    .poll(look)
    .toEqual(expected(['General', 'Flat', 'Kitchen'], 'Kitchen'))

  // Act and assert: another place
  await dashboard.editCategory('Kitchen')
  await dashboard.choose('Inside', 'Flat')
  await dashboard.saveCategory()
  await expect
    .poll(look)
    .toEqual(expected(['General', 'Flat', 'Flat / Kitchen'], 'Flat / Kitchen'))
  await dashboard.undo('Kitchen is in its old place again.')
  await expect
    .poll(look)
    .toEqual(expected(['General', 'Flat', 'Kitchen'], 'Kitchen'))

  // Act and assert: deleted, and the note stays open. The line is an older one by now, which stays where the website
  // had brought it with the deletion (#366). A line that was finished a moment ago goes along with its note.
  await app.putsAway('Repair the tap')
  await dashboard.deleteCategory('Kitchen', 'General')
  await expect
    .poll(look)
    .toEqual(expected(['General', 'Flat', 'Kitchen (deleted)'], 'General'))

  // Act and assert: Kitchen is back, and takes the writing. The Mac goes on showing its older line in General.
  await dashboard.undo('Kitchen is back with its 1 finished line.')
  await expect
    .poll(look)
    .toEqual(
      expected(
        ['General', 'Flat', 'Kitchen (deleted)', 'Kitchen'],
        'General',
        'Kitchen',
      ),
    )
  await app.moveWriting('Kitchen')
  await app.openCategory('Kitchen')
  await expect
    .poll(look)
    .toEqual(expected(['General', 'Flat', 'Kitchen'], 'General', 'Kitchen'))
})

test('a finished line that is put back into a category, which the website has brought back, is there on both, and nobody is asked (#477)', async ({
  person,
  mac,
}) => {
  // Arrange: the website has deleted Kitchen and taken that back, and the Mac has seen both
  const kitchen = await person.api.category.create({
    name: 'Kitchen',
    color: 'blue',
  })
  const app = await openConnected(mac, person)
  await app.startWriting()
  await app.openCategory('Kitchen')
  await expect.poll(async () => app.category.innerText()).toBe('Kitchen')
  await app.startWriting()
  await app.type('Repair the tap')
  await app.press('Meta+Enter')
  await app.putsAway('Repair the tap')
  const readCategories = async (): Promise<string[]> => {
    await app.comeBack()
    return app.readCategories()
  }
  const dashboard = await person.open('/home')
  await dashboard.deleteCategory(kitchen.name, 'General')
  await expect.poll(readCategories).toEqual(['General', 'Kitchen (deleted)'])
  await dashboard.undo('Kitchen is back with its 1 finished line.')
  await expect
    .poll(readCategories)
    .toEqual(['General', 'Kitchen (deleted)', 'Kitchen'])
  await app.moveWriting('Kitchen')

  // Act
  await app.moveInDetails('Repair the tap', 'Kitchen')
  await app.comeBack()

  // Assert
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([{ words: 'Repair the tap', category: 'Kitchen' }])
  await app.closeDetails()
  expect(await dashboard.readNews('Today')).toEqual([
    expect.stringMatching(/^Repair the tap · Kitchen · /),
  ])
})
