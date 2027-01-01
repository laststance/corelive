// Regression: the folder for dev runs overrode an explicit --user-data-dir, so isolated QA instances never started fresh
import { expect, test, vi } from 'vitest'

import { applyDevUserData } from './devUserData'

test('an unpackaged run launched with --user-data-dir keeps that isolated folder instead of the shared dev folder', () => {
  // Arrange
  const setPath = vi.fn()
  const fakeApp = {
    isPackaged: false,
    getPath: vi.fn(() => '/Users/test/Library/Application Support'),
    setPath,
    commandLine: { hasSwitch: (name: string) => name === 'user-data-dir' },
  }

  // Act
  const devPath = applyDevUserData(fakeApp)

  // Assert
  expect(devPath).toBeNull()
  expect(setPath).not.toHaveBeenCalled()
})
