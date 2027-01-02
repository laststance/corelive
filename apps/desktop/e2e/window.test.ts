import { expect } from 'vitest'

import { test } from './mac'

test('LiveEditor opens where it was, also after a quit right after it was moved', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()

  // Act
  await app.placeLiveEditor({ x: 140, y: 120, width: 520, height: 460 })
  // Without the checks of `quit`, which would give CoreLive time to save.
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()

  // Assert
  const again = await mac.openCoreLive()
  expect(await again.readPlace()).toEqual({
    x: 140,
    y: 120,
    width: 520,
    height: 460,
  })
})

// Value: protects=letters typed while the window is about to hide; fails_when=the field is off until the writing is saved, as up to 0.40.0, so that they are gone when the window stays or comes back; no_claim=letters that macOS gives to the next app.
test.for([
  'stays, because nothing can be saved',
  'comes back at once',
] as const)(
  'no letter is lost when LiveEditor is put away and %s',
  async (what, { mac }) => {
    // Arrange
    const app = await mac.openCoreLive()
    const words = Array.from({ length: 30 }, (_, index) => `w${index}`).join(
      ' ',
    )
    const canSave = what === 'comes back at once'
    await app.type('First. ')
    await expect
      .poll(async () => app.status.innerText())
      .toContain('Saved on this Mac')
    mac.allowSaving(canSave)

    // Act: a letter each 10 ms, and the window is put away in the middle
    const typing = app.pressAndType(app.note, words, 0, 10)
    await app.chooseMenu('Window', 'Show or Hide LiveEditor')
    if (canSave) await app.chooseMenu('Window', 'Show or Hide LiveEditor')
    await typing
    mac.allowSaving(true)

    // Assert
    await expect.poll(async () => app.note.inputValue()).toBe(`First. ${words}`)
  },
)
