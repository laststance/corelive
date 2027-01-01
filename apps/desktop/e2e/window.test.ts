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
