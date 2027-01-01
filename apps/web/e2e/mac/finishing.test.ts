import { expect } from 'vitest'

import { openConnected, test } from './connected'

test('a line that is finished on the Mac stands once in Today, the year, the Journal and EXP+, and goes away everywhere when it is taken back', async ({
  person,
  mac,
}) => {
  // Arrange: the Dashboard with the Journal of Work, and EXP+, stand open beside CoreLive
  const app = await openConnected(mac, person)
  await app.createCategory('Work')
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => {
      await dashboard.comeBack()
      return dashboard.readSidebar()
    })
    .toEqual(['General 0', 'Work 0'])
  await dashboard.page.getByRole('link', { name: 'Work', exact: true }).click()
  const exp = await person.open('/exp')
  await expect
    .poll(async () => exp.readCircles())
    .toEqual(['General 0', 'Work 0'])
  const line = expect.stringMatching(/^Send the invoice · Work · /)
  const today = dashboard.part('Activity').getByRole('button', {
    name: `${person.calendar.nameDay(0, 'long')}, 1 finished line`,
  })

  // Act
  await app.type('Send the invoice')
  await app.press('Meta+Enter')

  // Assert
  await expect.poll(async () => dashboard.readNews('Today')).toEqual([line])
  await expect.poll(async () => dashboard.readLines('Journal')).toEqual([line])
  await today.waitFor()
  await expect
    .poll(async () => {
      await exp.comeBack()
      return exp.readCircles()
    })
    .toEqual(['General 0', 'Work +1 today 1'])

  // Act
  await app.takeBackInDetails('Send the invoice')

  // Assert
  await expect.poll(async () => dashboard.readNews('Today')).toEqual([])
  await expect.poll(async () => dashboard.readLines('Journal')).toEqual([])
  await today.waitFor({ state: 'detached' })
  await expect
    .poll(async () => dashboard.readSidebar())
    .toEqual(['General 0', 'Work 0'])
  await expect
    .poll(async () => {
      await exp.comeBack()
      return exp.readCircles()
    })
    .toEqual(['General 0', 'Work 0'])
})
