import { expect } from 'vitest'

import type { Dashboard } from './Dashboard'
import { test } from './person'

/** Reads the color behind the page, which every palette has for itself. */
async function readBackground(dashboard: Dashboard): Promise<string> {
  return dashboard.page
    .locator('body')
    .evaluate((body) => getComputedStyle(body).backgroundColor)
}

test('a theme stays after a reload, and another browser of the same account has it too', async ({
  person,
}) => {
  // Arrange
  const dashboard = await person.open('/settings')
  const before = await readBackground(dashboard)

  // Act
  await dashboard.page.getByText('Harbor', { exact: true }).click()
  await dashboard.page.getByText('Saved.', { exact: true }).waitFor()

  // Assert: another color, and it stays
  await expect.poll(async () => readBackground(dashboard)).not.toBe(before)
  const chosen = await readBackground(dashboard)
  await dashboard.page.reload()
  await expect.poll(async () => readBackground(dashboard)).toBe(chosen)
  const otherBrowser = await person.open('/home')
  await expect.poll(async () => readBackground(otherBrowser)).toBe(chosen)
})
