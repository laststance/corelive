import { expect, test } from 'vitest'

import { findMacShortcut } from './mac-shortcuts'

// Value: protects=Spotlight, screenshots and Mission Control for every other app; fails_when=CoreLive may take their keys, or refuses its own default; no_claim=keys that somebody changed in System Settings.
test.each([
  ['CommandOrControl+Space', 'Spotlight'],
  ['Shift+CommandOrControl+4', 'screenshots'],
  ['CommandOrControl+Shift+4', 'screenshots'],
  ['Control+Up', 'Mission Control'],
  ['Command+Alt+Escape', 'closing an app that hangs'],
  ['Alt+Space', null],
  ['Alt+Shift+Space', null],
  ['CommandOrControl+Shift+Alt+Space', null],
  ['lone-modifier:rightOption', null],
  ['', null],
])('"%s" is used by macOS for: %s', (accelerator, name) => {
  // Act / Assert
  expect(findMacShortcut(accelerator)).toBe(name)
})
