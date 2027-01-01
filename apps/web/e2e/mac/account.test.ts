import { expect } from 'vitest'

import { openConnected, openCoreLive, test } from './connected'

test('the Mac keeps its writing and its finished lines when the account is deleted', async ({
  person,
  mac,
}) => {
  // Arrange
  const app = await openConnected(mac, person)
  await app.startWriting()
  await app.type('Send the invoice')
  await app.press('Meta+Enter')
  await app.press('Enter')
  await app.type('Write the report')
  const dashboard = await person.open('/home')
  await expect
    .poll(async () => dashboard.readNews('Today'))
    .toEqual([expect.stringMatching(/^Send the invoice · General · /)])

  // Act
  await dashboard.deleteAccount()
  await app.comeBack()

  // Assert
  await (
    await app.openAccount()
  )
    .getByText(
      /was deleted\. Your notes and finished lines are still on this Mac\./,
    )
    .waitFor()

  // Assert: also after a restart
  for (const isRestarted of [false, true]) {
    if (isRestarted) await app.quit()
    const shown = isRestarted ? await openCoreLive(mac, person, 'on') : app
    expect(await shown.note.inputValue()).toBe(
      '- [x] Send the invoice\nWrite the report',
    )
    await expect
      .poll(async () => shown.readFinishedLines())
      .toEqual([{ words: 'Send the invoice', category: 'General' }])
    await shown.closeDetails()
  }
})
