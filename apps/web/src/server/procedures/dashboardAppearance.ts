import {
  DashboardAppearanceSchema,
  GetDashboardAppearanceSchema,
  SetDashboardAppearanceSchema,
  toKnownTheme,
} from '@corelive/desktop-contract/dashboard-appearance'
import { eq, sql } from 'drizzle-orm'

import { db } from '@/db'
import { requireRow } from '@/db/requireRow'
import { dashboardAppearanceTable } from '@/db/schema'

import { authMiddleware } from '../middleware/auth'
import { assertAccount } from '../utils/assertAccount'

const theme = { theme: dashboardAppearanceTable.theme }

/** Reads the authenticated account's confirmed dashboard choice without initializing it.
 * @example await client.dashboardAppearance.get({expectedAccountId})
 */
export const getDashboardAppearance = authMiddleware
  .input(GetDashboardAppearanceSchema)
  .output(DashboardAppearanceSchema)
  .handler(async ({ input, context }) => {
    assertAccount(context.user.clerkId, input?.expectedAccountId)
    const [preference] = await db
      .select(theme)
      .from(dashboardAppearanceTable)
      .where(eq(dashboardAppearanceTable.userId, context.user.id))
      .limit(1)
    if (!preference) return { theme: null }
    return input?.knowsPalettesThatFollow
      ? preference
      : { theme: toKnownTheme(preference.theme) }
  })

/** Stores an explicit selection or atomically preserves the winning selection during browser migration.
 * @example await client.dashboardAppearance.set({theme:'system', initializeOnly:true, expectedAccountId})
 */
export const setDashboardAppearance = authMiddleware
  .input(SetDashboardAppearanceSchema)
  .output(DashboardAppearanceSchema)
  .handler(async ({ input, context }) => {
    assertAccount(context.user.clerkId, input.expectedAccountId)
    const saved = await db
      .insert(dashboardAppearanceTable)
      .values({ userId: context.user.id, theme: input.theme })
      .onConflictDoUpdate({
        target: dashboardAppearanceTable.userId,
        // PostgreSQL locks the conflicting row. A migration returns its current choice even if another browser won.
        set: {
          theme: input.initializeOnly
            ? sql`${dashboardAppearanceTable.theme}`
            : input.theme,
        },
      })
      .returning(theme)
    const row = requireRow(saved, 'dashboardAppearance.set')
    return input.knowsPalettesThatFollow
      ? row
      : { theme: toKnownTheme(row.theme) }
  })
