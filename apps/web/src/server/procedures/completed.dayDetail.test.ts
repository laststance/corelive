// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import { and, eq, isNull } from 'drizzle-orm'
import { afterEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import { requireRow } from '@/db/requireRow'
import {
  categoryTable,
  completedTable,
  todoTable,
  userTable,
} from '@/db/schema'

import { listCategories } from './category'
import { getDayDetail, getHeatmap } from './completed'
import { describeIfDb } from './describeIfDb'

/**
 * Real-DB harness for the L3 local-day bucketing of `getDayDetail`. Each test
 * seeds completions at a precise UTC instant (lazily upserting the user via the
 * REAL `authMiddleware` and get-or-creating the default category), then asserts which LOCAL calendar day they surface on
 * under different IANA zones. Several sequential round-trips per case, so the
 * suite gets a generous timeout to never flake on DB latency.
 */
vi.setConfig({ testTimeout: 30_000 })

function authContext(clerkId: string) {
  return {
    context: {
      headers: new Headers({ Authorization: `Bearer ${clerkId}` }),
    },
  }
}

// Track every clerkId a test touches so afterEach can delete the user and all
// FK-dependent rows in a safe order (User has no onDelete cascade from
// Completed/Todo/Category).
const createdClerkIds = new Set<string>()

function freshClerkId(): string {
  const clerkId = `test_day_detail_${randomUUID()}`
  createdClerkIds.add(clerkId)
  return clerkId
}

/**
 * Seeds exactly one Completed row at `completedAt`. `listCategories` runs the
 * REAL `authMiddleware`, which lazily upserts the DB user for a fresh clerkId —
 * the same bootstrap production does — then the row is written directly so the
 * test can pin an exact instant (no production mutation accepts one).
 */
async function seedCompletionAt(
  clerkId: string,
  title: string,
  completedAt: Date,
): Promise<void> {
  await seedCompletedTableRow(clerkId, title, completedAt)
}

/**
 * Writes one `Completed` row for `clerkId` at an exact instant, lazily creating
 * the DB user (via the real auth middleware) and the default "General" category
 * the way the Clerk webhook / seed do.
 *
 * @param clerkId - Clerk identity whose real DB user owns the completion.
 * @param title - Observable row title the assertions look for.
 * @param completedAt - Exact semantic completion instant.
 * @returns Nothing once the row is persisted.
 * @example
 * await seedCompletedTableRow('test_x', 'gym', new Date('2026-05-10T09:00:00Z'))
 */
async function seedCompletedTableRow(
  clerkId: string,
  title: string,
  completedAt: Date,
): Promise<void> {
  // Any authed procedure triggers authMiddleware's lazy user upsert; list is
  // the cheapest read-only one.
  await call(listCategories, undefined, authContext(clerkId))
  const user = requireRow(
    await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
      .limit(1),
    'user.select',
  )
  // Get-or-create "General": an existing row is left untouched, then read back.
  await db
    .insert(categoryTable)
    .values({
      name: 'General',
      color: 'blue',
      isDefault: true,
      userId: user.id,
    })
    .onConflictDoNothing({
      target: [categoryTable.name, categoryTable.userId],
      where: isNull(categoryTable.parentId),
    })
  const category = requireRow(
    await db
      .select()
      .from(categoryTable)
      .where(
        and(
          eq(categoryTable.name, 'General'),
          eq(categoryTable.userId, user.id),
        ),
      )
      .limit(1),
    'category.insert',
  )
  await db
    .insert(completedTable)
    .values({ title, completedAt, userId: user.id, categoryId: category.id })
}

afterEach(async () => {
  for (const clerkId of createdClerkIds) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
      .limit(1)
    if (!user) continue
    // FK-safe teardown: child rows before the user.
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
  createdClerkIds.clear()
})

describeIfDb('completed.getDayDetail local-day bucketing (L3)', () => {
  test('buckets a completion to its UTC calendar day when no timezone is supplied (legacy fallback)', async () => {
    // Arrange — one completion at 15:30 UTC on 2026-05-12.
    const clerkId = freshClerkId()
    await seedCompletionAt(
      clerkId,
      'evening reading',
      new Date('2026-05-12T15:30:00.000Z'),
    )

    // Act — query the calendar day with NO timezone (the pre-L3 behavior).
    const detail = await call(
      getDayDetail,
      { date: '2026-05-12' },
      authContext(clerkId),
    )

    // Assert — it lands on 2026-05-12 (the UTC day), exactly as before L3.
    expect(detail.count).toBe(1)
    expect(detail.tasks.map((task) => task.title)).toEqual(['evening reading'])
  })

  test('rolls a late-UTC completion forward to the next local day under a positive-offset zone (JST)', async () => {
    // Arrange — 15:30 UTC on 2026-05-12 is 00:30 JST on 2026-05-13.
    const clerkId = freshClerkId()
    await seedCompletionAt(
      clerkId,
      'midnight journaling',
      new Date('2026-05-12T15:30:00.000Z'),
    )

    // Act — the SAME completion, queried under Asia/Tokyo for both candidate days.
    const onJstNextDay = await call(
      getDayDetail,
      { date: '2026-05-13', timezone: 'Asia/Tokyo' },
      authContext(clerkId),
    )
    const onUtcDay = await call(
      getDayDetail,
      { date: '2026-05-12', timezone: 'Asia/Tokyo' },
      authContext(clerkId),
    )

    // Assert — it appears on the JST day (13th), the cell the user actually saw.
    expect(onJstNextDay.count).toBe(1)
    expect(onJstNextDay.tasks.map((task) => task.title)).toEqual([
      'midnight journaling',
    ])
    // The ±1-UTC-day over-fetch for the 12th DOES read this instant, but the
    // local-day filter drops it — proving buffer-day spill never leaks a cell.
    expect(onUtcDay.count).toBe(0)
  })

  test('rolls an early-UTC completion back to the previous local day under a negative-offset zone (America/New_York)', async () => {
    // Arrange — 02:30 UTC on 2026-05-12 is 22:30 EDT on 2026-05-11.
    const clerkId = freshClerkId()
    await seedCompletionAt(
      clerkId,
      'late-night gym',
      new Date('2026-05-12T02:30:00.000Z'),
    )

    // Act — query both candidate days under America/New_York.
    const onEdtPrevDay = await call(
      getDayDetail,
      { date: '2026-05-11', timezone: 'America/New_York' },
      authContext(clerkId),
    )
    const onUtcDay = await call(
      getDayDetail,
      { date: '2026-05-12', timezone: 'America/New_York' },
      authContext(clerkId),
    )

    // Assert — it appears on the EDT day (11th), not the UTC day (12th).
    expect(onEdtPrevDay.count).toBe(1)
    expect(onEdtPrevDay.tasks.map((task) => task.title)).toEqual([
      'late-night gym',
    ])
    expect(onUtcDay.count).toBe(0)
  })

  // Value: protects=an open Home that shows a time or title corrected on the Mac; fails_when=the heatmap answers the same as before, so the journal is not read again; no_claim=that the browser asks again (useDashboardFreshness.test.tsx).
  test('the heatmap differs after a time or a title was corrected within one day', async () => {
    // Arrange
    const clerkId = freshClerkId()
    const today = new Date()
    today.setUTCHours(0, 0, 0, 0)
    await seedCompletionAt(clerkId, 'Read a book', today)
    const read = async () =>
      call(getHeatmap, { days: 365, timezone: 'UTC' }, authContext(clerkId))
    const before = await read()
    const unchanged = await read()
    const user = requireRow(
      await db.select().from(userTable).where(eq(userTable.clerkId, clerkId)),
      'user.select',
    )
    const own = eq(completedTable.userId, user.id)

    // Act
    await db
      .update(completedTable)
      .set({ completedAt: new Date(today.getTime() + 1) })
      .where(own)
    const afterTime = await read()
    await db.update(completedTable).set({ title: 'Read two books' }).where(own)
    const afterTitle = await read()

    // Assert
    expect(before.total).toBe(1)
    expect(unchanged).toEqual(before)
    expect(afterTime.data).toEqual(before.data)
    expect(
      new Set([before, afterTime, afterTitle].map((view) => view.contentHash))
        .size,
    ).toBe(3)
  })

  // Value: protects=the review of a year that has ended, and the earlier years on the Dashboard; fails_when=a line outside the asked year counts, one at its edge is lost, or the account does not say where it begins; no_claim=what the browser draws.
  test('an earlier window ends on the asked local day and says where the account begins', async () => {
    // Arrange: Tokyo midnights around the year 2025.
    const clerkId = freshClerkId()
    for (const [title, instant] of [
      ['last minute of 2024', '2024-12-31T14:59:00.000Z'],
      ['first minute of 2025', '2024-12-31T15:00:00.000Z'],
      ['last minute of 2025', '2025-12-31T14:59:00.000Z'],
      ['first minute of 2026', '2025-12-31T15:00:00.000Z'],
    ] as const)
      await seedCompletionAt(clerkId, title, new Date(instant))
    const startedAt = Date.now()

    // Act
    const year = await call(
      getHeatmap,
      { days: 365, timezone: 'Asia/Tokyo', through: '2025-12-31' },
      authContext(clerkId),
    )

    // Assert
    expect(year.throughDate).toBe('2025-12-31')
    expect(year.total).toBe(2)
    expect(year.data.map(({ date }) => date).sort()).toEqual([
      '2025-01-01',
      '2025-12-31',
    ])
    expect(year.firstDay).toBe('2024-12-31')
    // The lines were stored now, whatever time they have themselves.
    expect(
      Math.abs(Date.parse(year.lastReceivedAt ?? '') - startedAt),
    ).toBeLessThan(60_000)
  })

  test('a window that would end in the future ends today, and an empty account has no edges', async () => {
    // Arrange
    const clerkId = freshClerkId()

    // Act
    const view = await call(
      getHeatmap,
      { days: 7, timezone: 'UTC', through: '9999-12-31' },
      authContext(clerkId),
    )

    // Assert
    expect(view.throughDate).toBe(new Date().toISOString().slice(0, 10))
    expect(view.firstDay).toBeNull()
    expect(view.lastReceivedAt).toBeNull()
  })
})
