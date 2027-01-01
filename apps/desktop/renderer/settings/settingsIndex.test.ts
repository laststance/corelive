import { describe, expect, test } from 'vitest'

import { findPlace, searchSettings } from './settingsIndex'

describe('searchSettings', () => {
  // Value: protects=people who do not know the names of CoreLive; fails_when=an everyday word does not lead to its setting first; no_claim=every word that somebody could think of.
  test.each([
    ['theme', 'Mode'],
    ['dark', 'Mode'],
    ['keyboard', 'Shortcut'],
    ['hotkey', 'Shortcut'],
    ['launch', 'Start at login'],
    ['startup', 'Start at login'],
    ['transparent', 'Window opacity'],
    ['mcp', 'AI agents'],
    ['mute', 'Sound when LiveEditor opens'],
    ['always on top', 'Keep on top'],
    ['full screen', 'Show on all desktops'],
    ['zoom', 'Font size'],
    ['browser', 'Chrome extension'],
    ['routine', 'Daily lines'],
    ['sign out', 'Account'],
    ['version', 'Updates'],
  ])('"%s" leads to %s first', (words, name) => {
    // Act / Assert
    expect(searchSettings(words)[0]?.name).toBe(name)
  })

  test('the name of a section brings all of its settings', () => {
    // Act / Assert
    expect(searchSettings('appearance').map(({ name }) => name)).toEqual([
      'Mode',
      'Palette',
      'Font',
      'Font size',
      'Text color',
      'Window opacity',
    ])
  })

  test('a setting with the word in its own name comes before the others', () => {
    // Act / Assert
    expect(searchSettings('color').map(({ name }) => name)).toEqual([
      'Text color',
      'Mode',
      'Palette',
      'Categories',
    ])
  })

  test('the middle of a word finds nothing, and neither do blanks', () => {
    // Act / Assert
    expect(searchSettings('utomat')).toEqual([])
    expect(searchSettings('  ')).toEqual([])
  })
})

test('a menu can lead to a section or to one setting, and an unknown name leads nowhere', () => {
  // Act / Assert
  expect(findPlace('Account')).toEqual({ section: 'Account', setting: null })
  expect(findPlace('updates')).toEqual({
    section: 'General',
    setting: 'updates',
  })
  expect(findPlace('Advanced')).toBeNull()
  expect(findPlace(null)).toBeNull()
})
