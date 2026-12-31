import { z } from 'zod'

import { getThemeId, THEME_FAMILY_IDS } from './theme-identity'

/** The palettes other than Default that follow the device. Released apps and older pages do not know them. */
const FamilySystemSchema = z.enum(
  THEME_FAMILY_IDS.filter((family) => family !== 'default').map(
    (family) => `${family}-system` as const,
  ),
)

/** The concrete palettes and `system`: what every released app knows, and what the agent tool of the Mac app takes. */
export const DashboardThemeSchema = z.enum([
  'system',
  ...THEME_FAMILY_IDS.flatMap((family) => [
    getThemeId(family, 'light'),
    getThemeId(family, 'dark'),
  ]),
])

/** The same, and each palette that follows the light or dark setting of the device. */
const DashboardThemeChoiceSchema = z.enum([
  ...DashboardThemeSchema.options,
  ...FamilySystemSchema.options,
])

/** Gives a caller that does not know `harbor-system` what it always got for a theme that follows the device.
 * @example toKnownTheme('harbor-system') // => 'system'
 */
export function toKnownTheme(theme: DashboardTheme): DashboardTheme {
  return FamilySystemSchema.safeParse(theme).success ? 'system' : theme
}
export type DashboardTheme = z.infer<typeof DashboardThemeChoiceSchema>

/** A newly connected account has no saved theme until a browser migrates or a user selects one. */
export const DashboardAppearanceSchema = z.strictObject({
  theme: DashboardThemeChoiceSchema.nullable(),
})
export type DashboardAppearance = z.infer<typeof DashboardAppearanceSchema>

const accountGuard = {
  expectedAccountId: z.string().min(1).optional(),
}
/** Says that the caller can read `harbor-system`. Without it the answer is `system`, see {@link toKnownTheme}. */
const knowsPalettesThatFollow = {
  knowsPalettesThatFollow: z.boolean().optional(),
}
/** Browsers pin reads to the initiating Clerk identity; the Mac verifies identity through its broker. */
export const GetDashboardAppearanceSchema = z
  .strictObject({ ...accountGuard, ...knowsPalettesThatFollow })
  .optional()
export type GetDashboardAppearance = z.infer<
  typeof GetDashboardAppearanceSchema
>
/** A one-time browser import preserves any choice that reached the account first. */
export const SetDashboardAppearanceSchema = z.strictObject({
  ...accountGuard,
  ...knowsPalettesThatFollow,
  theme: DashboardThemeChoiceSchema,
  initializeOnly: z.boolean().optional(),
})
export type SetDashboardAppearance = z.infer<
  typeof SetDashboardAppearanceSchema
>
