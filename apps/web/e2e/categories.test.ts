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
  await dashboard.stopRefreshing()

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
  await dashboard.stopRefreshing()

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
  await dashboard.stopRefreshing()

  // Act
  await dashboard.deleteCategory('Home', 'Garden')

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

test('beside one category, a day opens with its lines, and one button shows the whole day', async ({
  person,
}) => {
  // Arrange
  await person.api.category.create({ name: 'Home', color: 'green' })
  await person.finish('Ask about the lease', {
    category: 'General',
    daysAgo: 1,
    time: '09:00',
  })
  await person.finish('Pay the rent', {
    category: 'Home',
    daysAgo: 1,
    time: '08:00',
  })
  const dashboard = await person.open('/home')
  const { page } = dashboard
  await dashboard.choose('Filter finished lines by category', 'Home')
  const day = page.getByRole('dialog')
  const lines = day.getByRole('list', { name: 'Finished lines of this day' })

  // Act
  await page.getByRole('button', { name: /, 1 finished line in Home$/ }).click()

  // Assert
  await day.getByRole('heading', { name: '1 finished line in Home' }).waitFor()
  await expect.poll(async () => lines.innerText()).not.toContain('lease')
  expect(await lines.innerText()).toContain('Pay the rent')

  // Act
  await day.getByRole('button', { name: 'Show all 2' }).click()

  // Assert: now, and after a reload
  for (const isReloaded of [false, true]) {
    if (isReloaded) await page.reload()
    await day.getByRole('heading', { name: 'good day' }).waitFor()
    await expect.poll(async () => lines.innerText()).toContain('lease')
  }

  // Act
  await day.getByRole('button', { name: 'Only Home' }).click()

  // Assert
  await day.getByRole('heading', { name: '1 finished line in Home' }).waitFor()
  await expect.poll(async () => lines.innerText()).not.toContain('lease')
})

test('a category that is pressed without a connection says what waits, can be given up, and opens when the connection is back', async ({
  person,
}) => {
  // Arrange
  await person.api.category.create({ name: 'Home', color: 'green' })
  await person.finish('Ask about the lease', {
    category: 'General',
    daysAgo: 1,
    time: '09:00',
  })
  await person.finish('Pay the rent', {
    category: 'Home',
    daysAgo: 1,
    time: '08:00',
  })
  const dashboard = await person.open('/home')
  const { page } = dashboard
  const home = page.getByRole('link', { name: 'Home', exact: true })
  const notice = page.getByText('“Home” opens when the connection is back.')
  const allLines = [
    'Ask about the lease · General · 9:00 AM',
    'Pay the rent · Home · 8:00 AM',
  ]
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(allLines)
  // Low enough that the Journal stands below its edge
  await page.setViewportSize({ width: 1280, height: 400 })

  for (const wayOut of [
    page.getByRole('button', { name: 'Cancel' }),
    // Back to what is open already
    page.getByRole('link', { name: 'Dashboard', exact: true }),
  ]) {
    // Act
    await page.context().setOffline(true)
    await home.click()

    // Assert: the page stays where it is, with the lines from before
    await notice.waitFor()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(await dashboard.readLines('Journal')).toEqual(allLines)

    // Act
    await wayOut.click()
    await notice.waitFor({ state: 'hidden' })
    await page.context().setOffline(false)

    // Assert: it does not come back with the connection. A press that still waits opens within a second.
    await page.waitForTimeout(3_000)
    expect(new URL(page.url()).search).toBe('')
    expect(await page.getByText(/“Home”/).count()).toBe(0)
    expect(await dashboard.readLines('Journal')).toEqual(allLines)
  }

  // Act
  await page.context().setOffline(true)
  await home.click()
  await notice.waitFor()
  await page.context().setOffline(false)

  // Assert
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Pay the rent · Home · 8:00 AM'])
  await page.getByText(/“Home” opens/).waitFor({ state: 'hidden' })
})

test('a category with a long name does not make the page wider than a phone', async ({
  person,
}) => {
  // Arrange: two names of 30 characters, which stand beside each other in the list of the Journal
  const planning = await person.api.category.create({
    name: 'Quarterly planning and reviews',
    color: 'violet',
  })
  const meeting = await person.api.category.create({
    name: 'Wohnungsbaugenossenschaftstage',
    color: 'rose',
    parentId: planning.id,
  })
  await person.finish('Call the office', {
    category: 'Wohnungsbaugenossenschaftstage',
    daysAgo: 0,
    time: '08:00',
  })
  const { page } = await person.open('/home')
  await page.setViewportSize({ width: 320, height: 700 })

  // Act
  await page.goto(`/home?category=${meeting.id}`)
  await page
    .getByRole('combobox', { name: 'Filter finished lines by category' })
    .filter({ hasText: 'Quarterly planning' })
    .waitFor()

  // Assert
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0)
})
