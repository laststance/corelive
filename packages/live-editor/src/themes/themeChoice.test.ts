import { expect, test, vi } from 'vitest'

import { normalizeThemePreference } from './registry'
import { deriveThemeAxis } from './themeAxis'
import { readThemeChoice, resolveTheme, toStoredTheme } from './themeChoice'

// Value: protects=the palette and the mode that somebody chose; fails_when=a stored value comes back as another choice; no_claim=the colors.
test.each([
  ['system', { family: 'default', mode: 'system' }],
  ['dark', { family: 'default', mode: 'dark' }],
  ['harbor-light', { family: 'harbor', mode: 'light' }],
  ['harbor-system', { family: 'harbor', mode: 'system' }],
  ['rose-tea-system', { family: 'rose-tea', mode: 'system' }],
] as const)('"%s" is read and written as the same choice', (stored, choice) => {
  // Act / Assert
  expect(readThemeChoice(stored)).toEqual(choice)
  expect(toStoredTheme(choice)).toBe(stored)
})

test.each([
  ['default-dark', true, 'dark'],
  ['harbor-system', true, 'harbor-dark'],
  ['harbor-system', false, 'harbor-light'],
  ['system', true, 'dark'],
  ['iris-light', true, 'iris-light'],
  ['no-such-theme', false, 'light'],
  [undefined, true, 'dark'],
])(
  '"%s" on a Mac that is dark (%s) shows the theme "%s"',
  (stored, isDark, theme) => {
    // Act / Assert
    expect(resolveTheme(stored, isDark)).toBe(theme)
  },
)

// Value: protects=the look of somebody who goes back to an older version; fails_when=it cannot read the value; no_claim=none beyond protects.
test('an older version reads a palette that follows the Mac as System', () => {
  // Act / Assert
  expect(normalizeThemePreference('harbor-system')).toBe('system')
})

/** A picker over one stored value. */
function openPicker(value: string, hasSystemForAll: boolean) {
  const setValue = vi.fn()
  const axis = deriveThemeAxis({
    value,
    resolvedValue: 'dark',
    systemValue: 'dark',
    setValue,
    mounted: true,
    hasSystemForAll,
  })
  return { axis, setValue }
}

test('where the host keeps it for all, a palette keeps System and System keeps the palette', () => {
  // Arrange
  const { axis, setValue } = openPicker('system', true)

  // Act / Assert
  axis.setFamily('grove')
  expect(setValue).toHaveBeenLastCalledWith('grove-system')
  const grove = openPicker('grove-dark', true)
  expect(grove.axis.availableModes).toEqual(['light', 'dark', 'system'])
  grove.axis.setMode('system')
  expect(grove.setValue).toHaveBeenLastCalledWith('grove-system')
  const following = openPicker('grove-system', true).axis
  expect(following).toMatchObject({
    family: 'grove',
    mode: 'system',
    isSystem: true,
    resolvedMode: 'dark',
    activeId: 'grove-dark',
  })
})

test('where the host does not keep it for all, System stays with the Default palette', () => {
  // Arrange
  const { axis, setValue } = openPicker('system', false)

  // Act
  axis.setFamily('grove')

  // Assert
  expect(setValue).toHaveBeenLastCalledWith('grove-dark')
  expect(openPicker('grove-dark', false).axis.availableModes).toEqual([
    'light',
    'dark',
  ])
})
