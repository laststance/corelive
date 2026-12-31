import {
  GetDashboardAppearanceSchema,
  SetDashboardAppearanceSchema,
  type DashboardTheme,
} from '@corelive/desktop-contract/dashboard-appearance'
import { os } from '@orpc/server'

/**
 * Keeps one made-up account's theme in memory. `qa-dashboard.ts` serves it to every browser of the
 * Settings view; `homeFixture.tsx` answers the other views with it inside the page.
 * @example const dashboardAppearance = createAppearanceFixture()
 */
export function createAppearanceFixture() {
  let theme: DashboardTheme | null = null
  return {
    get: os.input(GetDashboardAppearanceSchema).handler(() => ({ theme })),
    set: os.input(SetDashboardAppearanceSchema).handler(({ input }) => {
      if (!input.initializeOnly || theme === null) theme = input.theme
      return { theme }
    }),
  }
}
