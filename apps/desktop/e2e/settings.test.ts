import { expect } from 'vitest'

import { test } from './mac'

test('LiveEditor follows “Clear finished lines” at once and after a restart', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Buy stamps\nWater the plants')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')

  // Act
  await app.pressMenuKey('⌘,')
  const clears = await app.findSwitch('Clear finished lines')
  await expect.poll(async () => clears.isChecked()).toBe(false)
  await clears.click()
  await expect.poll(async () => clears.isChecked()).toBe(true)

  // Assert: a line that is finished now leaves the note, and Details keeps it
  await app.note.click()
  await app.press('Meta+ArrowDown')
  await app.type('\nCall the dentist')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')
  await expect
    .poll(async () => app.readFinishedLines())
    .toEqual([
      { words: 'Call the dentist', category: 'General' },
      { words: 'Water the plants', category: 'General' },
    ])

  // Act and assert: the same after a restart
  await app.quit()
  const again = await mac.openCoreLive()
  await again.press('Meta+ArrowDown')
  await again.type('\nPay the rent')
  await again.press('Meta+Enter')
  await expect
    .poll(async () => again.note.inputValue())
    .toBe('Buy stamps\n- [x] Water the plants')
  await expect
    .poll(async () => again.readFinishedLines())
    .toEqual([
      { words: 'Pay the rent', category: 'General' },
      { words: 'Call the dentist', category: 'General' },
      { words: 'Water the plants', category: 'General' },
    ])
})

test('the icons in the Dock and in the menu bar stay away after a restart', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await expect
    .poll(async () => app.readMac())
    .toMatchObject({ hasDockIcon: true, hasMenuBarIcon: true })

  // Act
  await app.pressMenuKey('⌘,')
  for (const name of ['Show in Dock', 'Show in menu bar'])
    await (await app.findSwitch(name)).click()
  await expect
    .poll(async () => app.readMac())
    .toMatchObject({ hasDockIcon: false, hasMenuBarIcon: false })
  await app.quit()
  const again = await mac.openCoreLive()

  // Assert: the keys work at the end of the start, when both icons would be there
  await expect
    .poll(async () => again.readMac())
    .toEqual({
      hasDockIcon: false,
      hasMenuBarIcon: false,
      shortcuts: ['Alt+Space', 'CommandOrControl+M', 'CommandOrControl+N'],
    })
})

test('both shortcuts can be off at the same time, also after a restart', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.pressMenuKey('⌘,')
  const second = await app.findShortcut('Second shortcut')
  await second.click()
  await second.press('Control+Shift+B')
  await expect
    .poll(async () => (await app.readMac()).shortcuts)
    .toEqual([
      'Alt+Space',
      'CommandOrControl+M',
      'CommandOrControl+N',
      'Control+Shift+B',
    ])

  // Act
  for (const name of ['Second shortcut', 'Shortcut']) {
    const shortcut = await app.findShortcut(name)
    await shortcut.click()
    await shortcut.press('Backspace')
  }

  // Assert
  await expect
    .poll(async () => (await app.readMac()).shortcuts)
    .toEqual(['CommandOrControl+M', 'CommandOrControl+N'])
  await app.quit()
  const again = await mac.openCoreLive()
  await expect
    .poll(async () => (await again.readMac()).shortcuts)
    .toEqual(['CommandOrControl+M', 'CommandOrControl+N'])
})

test('the two shortcuts never have the same keys', async ({ mac }) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.pressMenuKey('⌘,')
  const second = await app.findShortcut('Second shortcut')

  // Act and assert: a person
  await second.click()
  await second.press('Alt+Space')
  await expect
    .poll(async () => second.page().getByRole('alert').innerText())
    .toBe('The other shortcut has these keys already. Choose other keys.')

  // Act and assert: what does not ask in Settings first, such as an AI agent
  const isSaved = await second.evaluate(async () =>
    window.settingsAPI?.liveEditor.setShortcutSecondary?.('alt+space'),
  )
  expect(isSaved).toBe(false)
  expect((await app.readMac()).shortcuts).toEqual([
    'Alt+Space',
    'CommandOrControl+M',
    'CommandOrControl+N',
  ])
})

test('keys that another app has are refused, and the shortcut from before goes on', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.takeKeys('Control+Shift+B')
  await app.pressMenuKey('⌘,')
  const shortcut = await app.findShortcut('Shortcut')

  // Act
  await shortcut.click()
  await shortcut.press('Control+Shift+B')

  // Assert
  await expect
    .poll(async () => shortcut.page().getByRole('alert').innerText())
    .toBe('Another app uses ⌃⇧B. Choose other keys.')
  expect((await app.readMac()).shortcuts).toEqual([
    'Alt+Space',
    'CommandOrControl+M',
    'CommandOrControl+N',
  ])
})
