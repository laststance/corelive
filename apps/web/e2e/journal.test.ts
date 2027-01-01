import { expect } from 'vitest'

import { test } from './person'

test('the Journal finds lines by their words, category and period, and keeps the choice after a reload', async ({
  person,
}) => {
  // Arrange: four lines about a lease, of which only one fits everything
  await person.api.category.create({ name: 'Home', color: 'green' })
  await person.finish('Call the dentist', {
    category: 'Home',
    daysAgo: 2,
    time: '08:00',
  })
  await person.finish('Ask about the lease', {
    category: 'General',
    daysAgo: 3,
    time: '08:00',
  })
  await person.finish('Lease: pay the rent', {
    category: 'Home',
    daysAgo: 29,
    time: '08:00',
  })
  await person.finish('Sign the lease', {
    category: 'Home',
    daysAgo: 30,
    time: '08:00',
  })
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual([
      'Call the dentist · Home · 8:00 AM',
      'Ask about the lease · General · 8:00 AM',
      'Lease: pay the rent · Home · 8:00 AM',
      'Sign the lease · Home · 8:00 AM',
    ])

  // Act and assert: the words
  await dashboard.searchJournal('lease')
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual([
      'Ask about the lease · General · 8:00 AM',
      'Lease: pay the rent · Home · 8:00 AM',
      'Sign the lease · Home · 8:00 AM',
    ])

  // Act and assert: the words in a category
  await dashboard.choose('Filter finished lines by category', 'Home')
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual([
      'Lease: pay the rent · Home · 8:00 AM',
      'Sign the lease · Home · 8:00 AM',
    ])

  // Act and assert: the words in a category and a period, which counts today as its first day
  await dashboard.page
    .getByRole('button', { name: /^Filter finished lines by period/ })
    .click()
  await dashboard.page
    .getByRole('button', { name: 'Last 30 days', exact: true })
    .click()
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Lease: pay the rent · Home · 8:00 AM'])

  // Act and assert: the same after a reload, and the page says what was chosen
  await dashboard.page.reload()
  const journal = dashboard.part('Journal')
  await expect
    .poll(async () => journal.getByRole('searchbox').inputValue())
    .toBe('lease')
  await journal
    .getByRole('combobox', { name: 'Filter finished lines by category' })
    .filter({ hasText: /^Home$/ })
    .waitFor()
  await journal.getByRole('button', { name: /Last 30 days$/ }).waitFor()
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Lease: pay the rent · Home · 8:00 AM'])
})
