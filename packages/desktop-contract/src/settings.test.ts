import { describe, expect, test } from 'vitest'

import { UserSettingsPatchSchema, UserSettingsStateSchema } from './settings'

describe('LiveEditor status visibility', () => {
  test('preserves visible status for old preferences and an explicit hidden preference', () => {
    // Arrange / Act
    const old = UserSettingsStateSchema.parse({ liveEditorFontSize: 20 })
    const hidden = UserSettingsStateSchema.parse({
      liveEditorShowStatusBar: false,
    })

    // Assert
    expect(old.liveEditorShowStatusBar).toBe(true)
    expect(old.liveEditorFontSize).toBe(20)
    expect(hidden.liveEditorShowStatusBar).toBe(false)
  })

  test('repairs corrupt stored visibility without discarding other preferences', () => {
    // Arrange / Act
    const result = UserSettingsStateSchema.parse({
      liveEditorShowStatusBar: 'hidden',
      liveEditorFontSize: 22,
    })

    // Assert
    expect(result.liveEditorShowStatusBar).toBe(true)
    expect(result.liveEditorFontSize).toBe(22)
  })

  test('rejects a malformed visibility command atomically while retaining numeric normalization', () => {
    // Arrange / Act
    const invalid = UserSettingsPatchSchema.safeParse({
      liveEditorShowStatusBar: 'hidden',
      liveEditorFontSize: 22,
    })
    const valid = UserSettingsPatchSchema.parse({
      liveEditorShowStatusBar: false,
      liveEditorFontSize: 100,
    })

    // Assert
    expect(invalid.success).toBe(false)
    expect(valid).toEqual({
      liveEditorShowStatusBar: false,
      liveEditorFontSize: 24,
    })
  })
})

describe('the switches of LiveEditor', () => {
  const SWITCHES = [
    ['liveEditorShowStatusBar', true],
    ['showTodayEmber', false],
    ['liveEditorCompactHeader', false],
    ['liveEditorClearOnComplete', false],
  ] as const

  // Value: protects=the notes, which are in the same file as the settings; fails_when=one switch with a broken value makes the whole file unreadable; no_claim=broken notes, which the checksum of the file finds.
  test.each(SWITCHES)(
    'a stored %s that is no switch goes back to its first value and keeps the other settings',
    (key, first) => {
      for (const broken of ['yes', null, 1]) {
        // Act
        const settings = UserSettingsStateSchema.parse({
          [key]: broken,
          liveEditorFontSize: 22,
        })

        // Assert
        expect(settings).toMatchObject({ [key]: first, liveEditorFontSize: 22 })
      }
    },
  )

  // Value: protects=a saved choice from a malformed change; fails_when=the repair of stored values turns "yes" into off and saves it; no_claim=none beyond protects.
  test.each(SWITCHES)('a change of %s to "yes" is refused', (key) => {
    // Act
    const change = UserSettingsPatchSchema.safeParse({ [key]: 'yes' })

    // Assert
    expect(change.success).toBe(false)
    expect(change.error?.issues[0]?.path).toEqual([key])
  })
})
