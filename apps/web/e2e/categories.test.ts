import { expect } from 'vitest'

import { test } from './person'

test('a category with a new name keeps its lines, and Undo gives the old name back', async ({
  person,
}) => {
  // Arrange
  await person.api.category.create({ name: 'Home', color: 'green' })
  await person.finish('Pay the rent', {
    category: 'Home',
    daysAgo: 1,
    time: '08:00',
  })
  const dashboard = await person.open('/home')

  // Act
  await dashboard.editCategory('Home')
  await dashboard.page.getByRole('textbox', { name: 'Name' }).fill('Flat')
  await dashboard.saveCategory()

  // Assert
  await expect
    .poll(async () => dashboard.readSidebar())
    .toEqual(['General 0', 'Flat 1'])
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Pay the rent · Flat · 8:00 AM'])

  // Act
  await dashboard.undo('Flat is called Home again.')

  // Assert: now, and after a reload, when the server answers again
  for (const isReloaded of [false, true]) {
    if (isReloaded) await dashboard.page.reload()
    await expect
      .poll(async () => dashboard.readSidebar())
      .toEqual(['General 0', 'Home 1'])
    await expect
      .poll(async () => dashboard.readLines('Journal'))
      .toEqual(['Pay the rent · Home · 8:00 AM'])
  }
})

test('a category that moves into another one keeps its lines, and Undo brings it back to the top', async ({
  person,
}) => {
  // Arrange
  await person.api.category.create({ name: 'Home', color: 'green' })
  await person.api.category.create({ name: 'Kitchen', color: 'blue' })
  await person.finish('Repair the tap', {
    category: 'Kitchen',
    daysAgo: 1,
    time: '08:00',
  })
  const dashboard = await person.open('/home')

  // Act
  await dashboard.editCategory('Kitchen')
  await dashboard.choose('Inside', 'Home')
  await dashboard.saveCategory()

  // Assert: Home counts the line of Kitchen too
  await expect
    .poll(async () => dashboard.readSidebar())
    .toEqual(['General 0', 'Home 1', '> Kitchen 1'])
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Repair the tap · Home / Kitchen · 8:00 AM'])

  // Act
  await dashboard.undo('Kitchen is in its old place again.')

  // Assert: now, and after a reload, when the server answers again
  for (const isReloaded of [false, true]) {
    if (isReloaded) await dashboard.page.reload()
    await expect
      .poll(async () => dashboard.readSidebar())
      .toEqual(['General 0', 'Home 0', 'Kitchen 1'])
    await expect
      .poll(async () => dashboard.readLines('Journal'))
      .toEqual(['Repair the tap · Kitchen · 8:00 AM'])
  }
})

test('no line is lost when a category is deleted, and Undo brings it back with its lines and its subcategory', async ({
  person,
}) => {
  // Arrange: a line directly in Home, one in Kitchen inside Home, and another place for lines
  await person.api.category.create({ name: 'Garden', color: 'amber' })
  const home = await person.api.category.create({
    name: 'Home',
    color: 'green',
  })
  await person.api.category.create({
    name: 'Kitchen',
    color: 'blue',
    parentId: home.id,
  })
  await person.finish('Repair the tap', {
    category: 'Kitchen',
    daysAgo: 2,
    time: '08:00',
  })
  await person.finish('Pay the rent', {
    category: 'Home',
    daysAgo: 1,
    time: '08:00',
  })
  const dashboard = await person.open('/home')

  // Act
  await dashboard.editCategory('Home')
  await dashboard.page
    .getByRole('button', { name: 'Delete Home', exact: true })
    .click()
  await dashboard.choose('Move finished lines to', 'Garden')
  await dashboard.page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click()
  await dashboard.page.getByRole('alertdialog').waitFor({ state: 'hidden' })
  await dashboard.page.keyboard.press('Escape')

  // Assert
  await expect
    .poll(async () => dashboard.readSidebar())
    .toEqual(['General 0', 'Garden 1', 'Kitchen 1'])
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual([
      'Pay the rent · Garden · 8:00 AM',
      'Repair the tap · Kitchen · 8:00 AM',
    ])

  // Act
  await dashboard.undo('Home is back with its 1 finished line.')

  // Assert: now, and after a reload, when the server answers again
  for (const isReloaded of [false, true]) {
    if (isReloaded) await dashboard.page.reload()
    await expect
      .poll(async () => dashboard.readSidebar())
      .toEqual(['General 0', 'Garden 0', 'Home 2', '> Kitchen 1'])
    await expect
      .poll(async () => dashboard.readLines('Journal'))
      .toEqual([
        'Pay the rent · Home · 8:00 AM',
        'Repair the tap · Home / Kitchen · 8:00 AM',
      ])
  }
})
