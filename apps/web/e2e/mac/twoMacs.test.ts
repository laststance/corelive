import { expect } from 'vitest'

import { openConnected, openCoreLive, test } from './connected'

test('a line that is changed on two Macs shows both versions, and the chosen one stands once on the website', async ({
  person,
  mac,
  otherMac,
}) => {
  // Arrange: a new Mac with everything of the old one, as Migration Assistant leaves it
  await person.api.category.create({ name: 'Work', color: 'green' })
  await person.api.category.create({ name: 'Home', color: 'rose' })
  const first = await openConnected(mac, person)
  await first.startWriting()
  await first.type('Send the invoice')
  await first.press('Meta+Enter')
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual([expect.stringMatching(/^Send the invoice · General · /)])
  await first.quit()
  await otherMac.copyFrom(mac)
  const old = await openCoreLive(mac, person, 'on')
  const other = await openCoreLive(otherMac, person, 'off')

  // Act
  await other.moveInDetails('Send the invoice', 'Home')
  await old.moveInDetails('Send the invoice', 'Work')
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual([expect.stringMatching(/^Send the invoice · Work · /)])
  await other.setConnection('on')
  await other.comeBack()

  // Assert: both versions stand there, and the website still has the first one
  const versions = await other.compareVersions()
  expect(await versions.innerText()).toMatch(
    /On this Mac\s+Send the invoice\s+Home · .*\s+On CoreLive Dashboard\s+Send the invoice\s+Work · /,
  )
  const newDashboard = await person.open('/home')
  await expect
    .poll(async () => newDashboard.readLines('Today'))
    .toEqual([expect.stringMatching(/^Send the invoice · Work · /)])

  // Act
  await versions
    .getByRole('button', { name: 'Keep the version on this Mac' })
    .click()

  // Assert
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual([expect.stringMatching(/^Send the invoice · Home · /)])
})
