// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/fetch'
import type { RouterClient } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { db } from '@/db'
import {
  categoryTable,
  completedTable,
  nodeAssignmentTable,
  skillNodeTable,
  skillTreeTable,
  todoTable,
  userTable,
} from '@/db/schema'
import { router, type AppRouter } from '@/server/router'

import { describeIfDb } from './describeIfDb'

vi.setConfig({ testTimeout: 30_000 })
const createdClerkIds = new Set<string>()

/** Encodes each integration call with the real link and decodes its response from the production handler, replacing only the network socket. @param clerkId - Isolated fixture identity, omitted for authentication failures. @example `const client = transportClient('test_transport_123')` */
function transportClient(
  clerkId?: string,
  responseStatuses: number[] = [],
): RouterClient<AppRouter> {
  const handler = new RPCHandler(router)
  return createORPCClient(
    new RPCLink({
      url: '/api/orpc',
      origin: 'http://localhost',
      headers: clerkId ? { authorization: `Bearer ${clerkId}` } : {},
      fetch: async (url, init) => {
        const request = new Request(url, init)
        const { response } = await handler.handle(request, {
          prefix: '/api/orpc',
          context: { headers: request.headers },
        })
        if (!response)
          throw new Error('The RPC request did not match a procedure')
        responseStatuses.push(response.status)
        return response
      },
    }),
  )
}

beforeEach(() => {
  // Freeze Date only, leaving the real socket and PostgreSQL timers untouched.
  vi.setSystemTime(new Date('2026-10-02T00:00:00.000Z'))
})

afterEach(async () => {
  vi.useRealTimers()
  // Remove only this suite's user-owned rows, leaving the owner's local QA database intact.
  for (const clerkId of createdClerkIds) {
    const [user] = await db
      .select()
      .from(userTable)
      .where(eq(userTable.clerkId, clerkId))
    if (!user) continue
    await db.delete(completedTable).where(eq(completedTable.userId, user.id))
    await db.delete(todoTable).where(eq(todoTable.userId, user.id))
    await db.delete(categoryTable).where(eq(categoryTable.userId, user.id))
    // Skill trees and assignments cascade from this isolated user.
    await db.delete(userTable).where(eq(userTable.id, user.id))
  }
  createdClerkIds.clear()
})

describeIfDb('v2 RPC transport with real PostgreSQL', () => {
  test('preserves existing Dashboard procedures and Date values across the RPC transport', async () => {
    // Arrange
    const clerkId = `test_transport_${randomUUID()}`
    createdClerkIds.add(clerkId)
    const client = transportClient(clerkId)
    const completedAt = new Date('2026-09-30T09:00:00.000Z')

    // Act — category CRUD establishes the fixture used by the remaining router groups.
    const categories = await client.category.list()
    const defaultCategory = categories.categories.find(
      (category) => category.isDefault,
    )!
    const createdCategory = await client.category.create({
      name: 'Transport category',
      color: 'blue',
    })
    const updatedCategory = await client.category.update({
      id: createdCategory.id,
      data: { name: 'Updated transport category' },
    })
    // Completed rows are written straight to the table: no router procedure creates them any more (desktop sync does).
    await db.insert(completedTable).values([
      {
        userId: createdCategory.userId,
        categoryId: createdCategory.id,
        title: 'Direct completion',
        completedAt: new Date(),
      },
      {
        userId: createdCategory.userId,
        categoryId: createdCategory.id,
        title: 'Legacy completion',
        completedAt,
      },
    ])
    const journal = await client.completed.journal({
      limit: 20,
      offset: 0,
      completedFrom: new Date('2026-09-30T00:00:00.000Z'),
      completedBefore: new Date('2026-10-01T00:00:00.000Z'),
    })
    const detail = await client.completed.dayDetail({
      date: '2026-09-30',
      timezone: 'UTC',
    })
    const heatmap = await client.completed.heatmap({
      days: 365,
      timezone: 'UTC',
    })
    const bootstrap = await client.home.bootstrap({
      heatmap: { days: 365, timezone: 'UTC' },
      journal: { limit: 10, offset: 0 },
    })
    const removedCategory = await client.category.delete({
      id: createdCategory.id,
    })
    // The browser sends the answer back as it came, so a Date must still be one on both ways.
    const restoredCategory = await client.category.restore(
      removedCategory.deleted,
    )
    const categoriesAfterUndo = await client.category.list()

    // Assert
    expect(updatedCategory.name).toBe('Updated transport category')
    expect(createdCategory.createdAt).toBeInstanceOf(Date)
    expect(journal.entries.map((entry) => entry.title)).toEqual([
      'Legacy completion',
    ])
    expect(journal.entries[0]!.completedAt).toEqual(
      new Date('2026-09-30T09:00:00.000Z'),
    )
    expect(detail.tasks[0]!.completedAt).toEqual(
      new Date('2026-09-30T09:00:00.000Z'),
    )
    expect(heatmap.total).toBe(2)
    expect(bootstrap.journal.total).toBe(2)
    expect(
      bootstrap.journal.entries.every(
        (entry) => entry.completedAt instanceof Date,
      ),
    ).toBe(true)
    expect(removedCategory).toEqual({
      success: true,
      movedToCategoryId: defaultCategory.id,
      promotedCategoryIds: [],
      deleted: expect.objectContaining({
        id: createdCategory.id,
        name: 'Updated transport category',
        color: 'blue',
        createdAt: createdCategory.createdAt,
        destinationId: defaultCategory.id,
        lineCount: 2,
      }),
    })
    expect(restoredCategory).toMatchObject({
      name: 'Updated transport category',
      lineCount: 2,
    })
    expect(categoriesAfterUndo.categories).toContainEqual(
      expect.objectContaining({
        id: createdCategory.id,
        createdAt: createdCategory.createdAt,
        completionCount: 2,
      }),
    )
  })

  test('CoreLive for Mac 0.36.0 is refused when an agent asks for skills, and the stored skills stay as they are', async () => {
    // Arrange
    const clerkId = `test_transport_skills_${randomUUID()}`
    createdClerkIds.add(clerkId)
    const client = transportClient(clerkId)
    const { categories } = await client.category.list()
    const general = categories.find(({ isDefault }) => isDefault)!
    const [todo] = await db
      .insert(todoTable)
      .values({
        userId: general.userId,
        categoryId: general.id,
        text: 'Read chapter 3',
        completed: true,
      })
      .returning({ id: todoTable.id })
    const [tree] = await db
      .insert(skillTreeTable)
      .values({ userId: general.userId, name: 'Earlier tree' })
      .returning({ id: skillTreeTable.id })
    const [node] = await db
      .insert(skillNodeTable)
      .values({ skillTreeId: tree!.id, name: 'Reading', x: 0, y: 0 })
      .returning({ id: skillNodeTable.id })
    const assignment = { nodeId: node!.id, todoId: todo!.id }
    await db
      .insert(nodeAssignmentTable)
      .values({ ...assignment, todoText: 'Read chapter 3' })
    const refusal = {
      code: 'NOT_FOUND',
      message:
        'Skill Tree is gone. EXP+ counts each finished line in its category.',
    }

    // Act
    const answers = await Promise.allSettled([
      client.skillTree.getMyTree(),
      client.skillTree.getUnassignedPoolPage({ pageSize: 50 }),
      client.skillTree.assignTask(assignment),
      client.skillTree.unassignTask(assignment),
    ])

    // Assert
    expect(answers).toEqual([
      { status: 'rejected', reason: expect.objectContaining(refusal) },
      { status: 'rejected', reason: expect.objectContaining(refusal) },
      { status: 'rejected', reason: expect.objectContaining(refusal) },
      { status: 'rejected', reason: expect.objectContaining(refusal) },
    ])
    expect(
      await db
        .select({
          nodeId: nodeAssignmentTable.nodeId,
          todoId: nodeAssignmentTable.todoId,
        })
        .from(nodeAssignmentTable)
        .innerJoin(
          skillNodeTable,
          eq(skillNodeTable.id, nodeAssignmentTable.nodeId),
        )
        .where(eq(skillNodeTable.skillTreeId, tree!.id)),
    ).toEqual([assignment])
  })

  test('delivers the existing UNAUTHORIZED error over the v2 wire for missing authentication', async () => {
    // Arrange
    const responseStatuses: number[] = []
    const client = transportClient(undefined, responseStatuses)

    // Act
    const request = client.category.list()

    // Assert
    await expect(request).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: 'Authentication required',
    })
    expect(responseStatuses).toEqual([401])
  })

  test('rejects invalid journal input through v2 decoding before running the procedure', async () => {
    // Arrange
    const clerkId = `test_transport_${randomUUID()}`
    createdClerkIds.add(clerkId)
    const responseStatuses: number[] = []
    const client = transportClient(clerkId, responseStatuses)

    // Act
    const request = client.completed.journal({ limit: 0, offset: 0 })

    // Assert
    await expect(request).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect(responseStatuses).toEqual([400])
  })
})
