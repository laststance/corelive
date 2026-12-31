import {
  getThemeId,
  getThemeMode,
  normalizeThemePreference,
  THEME_FAMILY_IDS,
  THEME_REGISTRY,
  type ThemeFamilyId,
  type ThemeId,
} from './registry'
import type { ThemeModeChoice } from './themeAxis'

/** The palette and the mode that somebody chose, as two choices. */
export interface ThemeChoice {
  family: ThemeFamilyId
  mode: ThemeModeChoice
}

/** A palette other than Default that follows the light or dark setting of the device. */
type FamilySystemId = `${Exclude<ThemeFamilyId, 'default'>}-system`

/** Writes a choice as the one value that is kept: in the workspace of the Mac app, or in the account of the website.
 * @example toStoredTheme({ family: 'harbor', mode: 'system' }) // => 'harbor-system'
 * @example toStoredTheme({ family: 'default', mode: 'system' }) // => 'system'
 */
export function toStoredTheme({
  family,
  mode,
}: ThemeChoice): ThemeId | FamilySystemId | 'system' {
  if (mode !== 'system') return getThemeId(family, mode)
  return family === 'default' ? 'system' : `${family}-system`
}

/** Every palette other than Default, following the device. */
export const FAMILY_SYSTEM_IDS = THEME_FAMILY_IDS.flatMap((family) =>
  family === 'default' ? [] : [`${family}-system` as const],
)

/**
 * Reads the stored value, where every palette can follow the device.
 *
 * An older version of the Mac app or of the website reads `harbor-system` as `system`, so nothing breaks when
 * somebody goes back to it.
 * @param value - Any stored value; an unknown one is the choice of a new person.
 * @example readThemeChoice('harbor-system') // => { family: 'harbor', mode: 'system' }
 */
export function readThemeChoice(value: unknown): ThemeChoice {
  const family = THEME_FAMILY_IDS.find(
    (id) => id !== 'default' && value === `${id}-system`,
  )
  if (family) return { family, mode: 'system' }
  const preference = normalizeThemePreference(value)
  return preference === 'system'
    ? { family: 'default', mode: 'system' }
    : {
        family: THEME_REGISTRY[preference].family,
        mode: getThemeMode(preference),
      }
}

/**
 * Finds the theme that a stored value means now. The website asks with the setting of the browser.
 * LiveEditor, Settings and the update window of the Mac app ask with the setting of the Mac.
 * @example resolveTheme('harbor-system', true) // => 'harbor-dark'
 */
export function resolveTheme(value: unknown, isMacDark: boolean): ThemeId {
  const { family, mode } = readThemeChoice(value)
  return getThemeId(
    family,
    mode === 'system' ? (isMacDark ? 'dark' : 'light') : mode,
  )
}
