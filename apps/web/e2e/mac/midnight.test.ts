import { expect } from 'vitest'

import { openConnected, test } from './connected'

test('a line from 23:59 and one from 00:00 stand on two days on the Mac and on the website', async ({
  person,
  mac,
}) => {
  // Arrange
  const { calendar } = person
  const app = await openConnected(mac, person)
  await app.startWriting()

  // Act
  await app.setClock(calendar.moment(1, '23:59'))
  await app.type('Close the window')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Close the window')
  await app.press('Enter')
  await app.setClock(calendar.moment(0, '00:00'))
  await app.type('Turn off the lamp')
  await app.press('Meta+Enter')

  // Assert: the Mac
  await expect
    .poll(async () => app.readYear())
    .toEqual([
      `${calendar.nameDay(1, 'long')}, 1 finished line`,
      `${calendar.nameDay(0, 'long')}, 1 finished line`,
    ])

  // Assert: the website
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual(['Turn off the lamp · General · 12:00 AM'])
  await expect
    .poll(async () => dashboard.readNews('Journal'))
    .toEqual(['Close the window · General · 11:59 PM'])
  expect(await dashboard.readDays()).toEqual([calendar.nameDay(1)])
})
