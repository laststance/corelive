import { expect } from 'vitest'

import { openConnected, openCoreLive, test } from './connected'

test('lines that are finished without a connection arrive once each when it is back, also after a restart', async ({
  person,
  mac,
}) => {
  // Arrange: a connected Mac without a connection
  const app = await openConnected(mac, person)
  await app.setConnection('off')
  await app.startWriting()

  // Act: one line before CoreLive quits, and one after
  await app.type('Reply to Ada')
  await app.press('Meta+Enter')
  await (
    await app.openAccount()
  )
    .getByText(/^1 finished line waiting to send/)
    .waitFor()
  await app.quit()
  const again = await openCoreLive(mac, person, 'off')
  await again.press('Enter')
  await again.type('Order the paper')
  await again.press('Meta+Enter')
  await (
    await again.openAccount()
  )
    .getByText(/^2 finished lines waiting to send/)
    .waitFor()

  // Assert: nothing has left the Mac
  const dashboard = await person.open('/home')
  await dashboard.page
    .getByText('Your first finished line shows up here.')
    .waitFor()

  // Act
  await again.setConnection('on')
  await again.comeBack()

  // Assert: both are there, and no second copy comes with the rest of the sync
  const lines = [
    expect.stringMatching(/^Order the paper · General · /),
    expect.stringMatching(/^Reply to Ada · General · /),
  ]
  await expect.poll(async () => dashboard.readNews('Today')).toEqual(lines)
  await (await again.openAccount()).getByText(/^Up to date/).waitFor()
  const newDashboard = await person.open('/home')
  await expect.poll(async () => newDashboard.readLines('Today')).toEqual(lines)
})

test('a line stands once on the website when the connection breaks before the Mac hears that it has arrived', async ({
  person,
  mac,
}) => {
  // Arrange
  const app = await openConnected(mac, person)
  const dashboard = await person.open('/home')
  const line = expect.stringMatching(/^Reply to Ada · General · /)
  await app.startWriting()

  // Act: the website has the line, and the Mac does not know it
  await app.breakConnectionAfter('Reply to Ada')
  await app.type('Reply to Ada')
  await app.press('Meta+Enter')
  await expect.poll(async () => dashboard.readNews('Today')).toEqual([line])
  const account = await app.openAccount()
  await account.getByText(/^1 finished line waiting to send/).waitFor()
  await app.setConnection('on')
  await app.comeBack()

  // Assert
  await account.getByText(/^Up to date/).waitFor()
  const newDashboard = await person.open('/home')
  await expect.poll(async () => newDashboard.readLines('Today')).toEqual([line])
})
