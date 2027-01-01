import { expect } from 'vitest'

import type { Dashboard } from './Dashboard'
import { test } from './person'

/** Reads the color behind the page, which every palette has for itself, after it has faded in. */
async function readBackground(dashboard: Dashboard): Promise<string> {
  return dashboard.page.locator('body').evaluate(async (body) => {
    await Promise.allSettled(
      body.getAnimations().map(async (fade) => fade.finished),
    )
    return getComputedStyle(body).backgroundColor
  })
}

test('a theme stays after a reload, and another browser of the same account has it too', async ({
  person,
}) => {
  // Arrange: an account with a theme from an earlier visit
  await person.api.dashboardAppearance.set({
    theme: 'light',
    expectedAccountId: person.id,
    knowsPalettesThatFollow: true,
  })
  const dashboard = await person.open('/settings')
  await dashboard.page
    .getByRole('radio', { name: 'Light', checked: true })
    .waitFor()
  const before = await readBackground(dashboard)

  // Act
  await dashboard.page.getByText('Harbor', { exact: true }).click()
  await dashboard.page.getByText('Saved.', { exact: true }).waitFor()

  // Assert: another color, and it stays
  const chosen = await readBackground(dashboard)
  expect(chosen).not.toBe(before)
  await dashboard.page.reload()
  await expect.poll(async () => readBackground(dashboard)).toBe(chosen)
  const otherBrowser = await person.open('/settings')
  await otherBrowser.page
    .getByRole('radio', { name: 'Harbor', checked: true })
    .waitFor()
  await expect.poll(async () => readBackground(otherBrowser)).toBe(chosen)
})
