import { Client } from 'pg'
import { expect, inject } from 'vitest'

import { test } from './person'

/** Names the tables with a row that belongs to an account or holds its ID. */
async function findTables(
  accountId: string,
  userId: number,
): Promise<string[]> {
  const database = new Client(inject('database'))
  await database.connect()
  try {
    const { rows } = await database.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY name`,
    )
    const found = []
    for (const { name } of rows) {
      const { rowCount } = await database.query(
        `SELECT FROM "${name}" AS entry WHERE to_jsonb(entry)->>'userId' = $1 OR to_jsonb(entry)::text LIKE $2 LIMIT 1`,
        [String(userId), `%${accountId}%`],
      )
      if (rowCount) found.push(name)
    }
    return found
  } finally {
    await database.end()
  }
}

test('deleting the account leaves nothing of it in the database, and ends the sign-in', async ({
  person,
}) => {
  // Arrange: an account with a category, a subcategory, a line and a theme
  const home = await person.api.category.create({
    name: 'Home',
    color: 'green',
  })
  await person.api.category.create({
    name: 'Kitchen',
    color: 'blue',
    parentId: home.id,
  })
  await person.finish('Repair the tap', {
    category: 'Kitchen',
    daysAgo: 1,
    time: '08:00',
  })
  const { page } = await person.open('/settings')
  await page.getByText('Harbor', { exact: true }).click()
  await page.getByText('Saved.', { exact: true }).waitFor()
  expect(await findTables(person.id, home.userId)).toEqual([
    'Category',
    'Completed',
    'CompletionSyncReceipt',
    'CompletionSyncState',
    'DashboardAppearance',
    'User',
  ])

  // Act
  await page.getByRole('button', { name: 'Delete account' }).click()
  const question = page.getByRole('alertdialog')
  await question.getByRole('textbox').fill('delete')
  await question.getByRole('button', { name: 'Delete account' }).click()

  // Assert: the start page, and a sign-in that no longer works
  await page.getByRole('heading', { name: 'What you finish stays.' }).waitFor()
  await page.goto('/home')
  expect(new URL(page.url()).pathname).toBe('/login')
  const clerkUser = `${inject('internet')}/api.clerk.com/v1/users/${person.id}`
  expect((await fetch(clerkUser)).status).toBe(404)

  // Assert: only the ID stays, so that an old Mac cannot bring the account back
  expect(await findTables(person.id, home.userId)).toEqual(['DeletedAccount'])
})
