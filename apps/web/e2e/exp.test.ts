import { expect } from 'vitest'

import { test } from './person'

test('EXP+, the sidebar and the Journal count the same lines in a category and its subcategory', async ({
  person,
}) => {
  // Arrange: Home has two lines, and Kitchen inside Home has one from today
  const home = await person.api.category.create({
    name: 'Home',
    color: 'green',
  })
  await person.api.category.create({
    name: 'Kitchen',
    color: 'blue',
    parentId: home.id,
  })
  await person.finish('Reply to Ada', {
    category: 'General',
    daysAgo: 400,
    time: '08:00',
  })
  await person.finish('Repair the tap', {
    category: 'Kitchen',
    daysAgo: 0,
    time: '08:00',
  })
  await person.finish('Water the plants', {
    category: 'Home',
    daysAgo: 2,
    time: '08:00',
  })
  await person.finish('Pay the rent', {
    category: 'Home',
    daysAgo: 1,
    time: '08:00',
  })

  // Act
  const dashboard = await person.open('/exp')

  // Assert
  await expect
    .poll(async () => dashboard.readCircles())
    .toEqual(['General 1', 'Home +1 today 3', 'Kitchen +1 today 1'])
  await dashboard.page
    .getByRole('button', { name: '1 finished line today' })
    .waitFor()

  // Act and assert: the sidebar, which folds its categories on this page
  await dashboard.page.getByRole('button', { name: 'Categories' }).click()
  await expect
    .poll(async () => dashboard.readSidebar())
    .toEqual(['General 1', 'Home 3', '> Kitchen 1'])

  // Act: the number in the sidebar leads to the lines that it counts
  await dashboard.page.getByRole('link', { name: 'Home', exact: true }).click()

  // Assert
  await dashboard
    .part('Journal')
    .getByText('3 finished lines found', { exact: true })
    .waitFor()
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual([
      'Repair the tap · Home / Kitchen · 8:00 AM',
      'Pay the rent · Home · 8:00 AM',
      'Water the plants · Home · 8:00 AM',
    ])
})
