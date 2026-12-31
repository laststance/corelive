/**
 * @fileoverview Settings that change the Mac and are saved.
 *
 * Value: protects=a switch that tells the truth; fails_when=the icon changes although the setting was not saved,
 * or the settings remember the refused value; no_claim=the Dock and the menu bar themselves, which the VM shows.
 */
import { expect, test } from 'vitest'

import { applyAndSave } from './applyAndSave'

/** Stands for an icon and its setting; `canSave` false is a full disk, where the memory changes all the same.
 * @example const mac = fakeMac({ canSave: false })
 */
function fakeMac({ canSave = true, canApply = true } = {}) {
  const mac = { isShown: true, remembered: true }
  return {
    mac,
    apply: async (isShown: boolean): Promise<boolean> => {
      if (canApply) mac.isShown = isShown
      return canApply
    },
    save: (isShown: boolean): boolean => {
      mac.remembered = isShown
      return canSave
    },
  }
}

test.each([
  { what: 'both work', can: {}, isDone: true, isShown: false },
  {
    what: 'the setting cannot be saved',
    can: { canSave: false },
    isDone: false,
    isShown: true,
  },
  {
    what: 'the Mac refuses',
    can: { canApply: false },
    isDone: false,
    isShown: true,
  },
])(
  'when $what, the icon and its setting agree',
  async ({ can, isDone, isShown }) => {
    // Arrange
    const { mac, apply, save } = fakeMac(can)

    // Act
    const result = await applyAndSave({
      before: true,
      next: false,
      apply,
      save,
    })

    // Assert
    expect(result).toBe(isDone)
    expect(mac).toEqual({ isShown, remembered: isShown })
  },
)
