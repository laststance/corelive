import { expect } from 'vitest'

import { test } from './person'

test('a line from 23:59 and one from 00:00 stand on two days in Today, the Journal and the year', async ({
  person,
}) => {
  // Arrange
  await person.finish('Close the window', {
    category: 'General',
    daysAgo: 1,
    time: '23:59',
  })
  await person.finish('Turn off the lamp', {
    category: 'General',
    daysAgo: 0,
    time: '00:00',
  })

  // Act
  const dashboard = await person.open('/home')

  // Assert
  await expect
    .poll(async () => dashboard.readLines('Today'))
    .toEqual(['Turn off the lamp · General · 12:00 AM'])
  await expect
    .poll(async () => dashboard.readLines('Journal'))
    .toEqual(['Close the window · General · 11:59 PM'])
  await expect
    .poll(async () => dashboard.readDays())
    .toEqual([person.calendar.nameDay(1)])
  await dashboard
    .part('Today')
    .getByText(/^1 finished line(?!s)/)
    .waitFor()
  const year = dashboard.part('Activity')
  await year.getByText('2 finished lines', { exact: true }).waitFor()
  for (const daysAgo of [0, 1])
    await year
      .getByRole('button', {
        name: `${person.calendar.nameDay(daysAgo, 'long')}, 1 finished line`,
      })
      .waitFor()
})
