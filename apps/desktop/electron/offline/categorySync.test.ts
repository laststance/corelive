import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { EditorCategory } from '@corelive/desktop-contract/offline-workspace'
import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineWorkspace,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, describe, expect, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import {
  dashboardPaths,
  localPaths,
  runPass,
  runUntilSettled,
  sendPending,
} from './categorySyncTestkit'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { categoryThatTookOver } from './effectiveCategory'
import { createFakeDashboard } from './fakeDashboard'
import { WorkspaceCommandError } from './WorkspaceCommandError'
import { WorkspaceService } from './WorkspaceService'

const accountId = 'account-a'
const directories: string[] = []
const general = categoryUuid(1)
const work = categoryUuid(2)

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (path) => rm(path, { recursive: true })),
  )
})

/** Builds a server category row. */
function remoteCategory(
  id: number,
  name: string,
  extra: Partial<EditorCategory> = {},
): EditorCategory {
  return {
    id,
    name,
    color: 'blue',
    isDefault: false,
    parentId: null,
    removed: false,
    ...extra,
  }
}

/**
 * An unbound device workspace plus a fake dashboard holding the same default category.
 * @example const fx = await createFixture({ local: ['General', 'Work'] })
 */
async function createFixture(
  input: {
    local?: string[]
    remote?: EditorCategory[]
    notes?: Record<number, string>
  } = {},
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-category-sync-'))
  directories.push(directory)
  const openFile = () =>
    new AtomicWorkspaceFile({
      directory,
      ownerId: DEVICE_OWNER_ID,
      fileName: DEVICE_WORKSPACE_FILE_NAME,
      parse: OfflineWorkspaceSchema.parse,
    })
  const file = openFile()
  await file.initialize(
    buildDeviceWorkspace({
      categoryNames: input.local ?? ['General', 'Work'],
      notes: input.notes ?? {},
    }),
  )
  let counter = 100
  const service = new WorkspaceService(
    file,
    () => 1_800_000_000_000,
    () => categoryUuid(counter++),
  )
  const dashboard = createFakeDashboard(
    input.remote ?? [
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ],
  )
  const command = async (
    body: Omit<WorkspaceCommand, 'commandId'> & Record<string, unknown>,
  ): Promise<OfflineWorkspace> =>
    service.execute({ ...body, commandId: randomUUID() })
  const reopen = (): WorkspaceService =>
    new WorkspaceService(
      file,
      () => 1_800_000_000_000,
      () => categoryUuid(counter++),
    )
  return { file, openFile, service, dashboard, command, reopen }
}

/** The refusal reason of a command that must be refused. */
async function refusal(
  promise: Promise<unknown>,
): Promise<{ reason: string; detail?: string }> {
  try {
    await promise
  } catch (error) {
    if (error instanceof WorkspaceCommandError)
      return { reason: error.reason, detail: error.detail }
    throw error
  }
  throw new Error('Expected a refusal')
}

describe('attaching with local categories (C19, D4)', () => {
  test('categories edited while detached reach the Dashboard on attach with no spurious conflict', async () => {
    // Arrange
    const fx = await createFixture()
    const idea = randomUUID()
    await fx.command({
      type: 'categoryCreate',
      categoryId: idea,
      name: 'Ideas',
      color: 'rose',
      parentId: null,
    })
    await fx.command({
      type: 'categoryRecolor',
      categoryId: work,
      color: 'amber',
    })
    await fx.command({
      type: 'categoryRecolor',
      categoryId: general,
      color: 'green',
    })

    // Act: attach, then edit again and refresh once more.
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRecolor',
      categoryId: idea,
      color: 'violet',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'green',
      Work: 'amber',
      Ideas: 'violet',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(state.binding?.declined).toEqual({})
  })

  test('the local default pairs with the Dashboard default even when its color differs', async () => {
    // Arrange
    const fx = await createFixture({
      remote: [
        remoteCategory(7, 'General', { isDefault: true, color: 'rose' }),
      ],
      local: ['General'],
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.binding?.serverCategoryIds[general]).toBe(7)
    expect(dashboardPaths(fx.dashboard)).toEqual({ General: 'blue' })
  })

  test('a replayed create that adopts a same-path dashboard category recolors it without another refresh', async () => {
    // Arrange: the local Work is blue; the Dashboard Work is rose.
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work', { color: 'rose' }),
      ],
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert: matched by name path, local blue is a local edit and wins.
    expect(dashboardPaths(fx.dashboard).Work).toBe('blue')
    expect(
      (await fx.file.read()).categories.filter((c) => c.name === 'Work'),
    ).toHaveLength(1)
  })
})

describe('three-way merge of one field (D4 table, C8, C18)', () => {
  test('a dashboard rename applies locally when this Mac did not change the name', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webRename(2, 'Clients')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(localPaths(await fx.file.read())).toEqual({
      General: 'blue',
      Clients: 'blue',
    })
  })

  test('both sides renaming shows the Dashboard name and keeps this Mac name as a row that Use applies with the new expected value', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({ type: 'categoryRename', categoryId: work, name: 'Mine' })
    fx.dashboard.webRename(2, 'Theirs')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const rows = (await fx.service.syncDetails()).rows

    // Assert: dashboard wins visibly, Mac value kept as a row.
    expect(localPaths(await fx.file.read())).toEqual({
      General: 'blue',
      Theirs: 'blue',
    })
    expect(rows).toEqual([
      expect.objectContaining({
        type: 'conflict',
        field: 'name',
        macValue: 'Mine',
        dashboardValue: 'Theirs',
        actions: ['use-mac-value', 'keep-dashboard-value'],
      }),
    ])

    // Act: Use "Mine" queues a rename whose expected is the Dashboard value just received (C24).
    await fx.command({
      type: 'syncDetailAction',
      rowId: rows[0]!.id,
      action: 'use-mac-value',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Mine: 'blue',
    })
    const renames = fx.dashboard.applied().filter((op) => op.type === 'rename')
    expect(renames.at(-1)).toMatchObject({
      name: 'Mine',
      expected: { name: 'Theirs' },
    })
    expect((await fx.service.syncDetails()).rows).toEqual([])
    expect((await fx.service.syncDetails()).history[0]).toMatchObject({
      kind: 'resolved',
      field: 'name',
    })
  })

  test('Keep dashboard value queues nothing and moves the conflict row to History', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRecolor',
      categoryId: work,
      color: 'green',
    })
    fx.dashboard.webRecolor(2, 'rose')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const [row] = (await fx.service.syncDetails()).rows
    const sentBefore = fx.dashboard.applied().length

    // Act
    await fx.command({
      type: 'syncDetailAction',
      rowId: row!.id,
      action: 'keep-dashboard-value',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.applied()).toHaveLength(sentBefore)
    expect((await fx.service.syncDetails()).rows).toEqual([])
    expect(localPaths(await fx.file.read()).Work).toBe('rose')
  })

  test('a rename the Dashboard rejects as name-taken stays declined across two refreshes and never re-queues', async () => {
    // Arrange: refresh once, rename locally, then the Dashboard gains the same name before sending.
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Ideas',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Ideas')
    await sendPending(fx.service, fx.dashboard, accountId)

    // Act
    await runPass(fx.service, fx.dashboard, accountId)
    await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    const renames = fx.dashboard.applied().filter((op) => op.type === 'rename')
    expect(renames).toHaveLength(0)
    const state = await fx.file.read()
    expect(Object.values(state.categoryOutbox)).toEqual([])
    const [row] = (await fx.service.syncDetails()).rows
    expect(row).toMatchObject({
      type: 'name-taken',
      categoryPath: 'Work',
      macValue: 'Ideas',
      dashboardValue: 'Work',
      actions: ['choose-another-name', 'keep-dashboard-value'],
    })
    // The local set stays valid (EA5): the colliding desired name is not applied locally.
    expect(localPaths(state)).toEqual({
      General: 'blue',
      Work: 'blue',
      Ideas: 'blue',
    })

    // Act: Choose another name queues a fresh rename with expected = the Dashboard name.
    await fx.command({
      type: 'syncDetailAction',
      rowId: row!.id,
      action: 'choose-another-name',
      name: 'Notes',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Notes: 'blue',
      Ideas: 'blue',
    })
  })

  test('a later recolor of the same category still sends after its rename was declined', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Ideas',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Ideas')
    await sendPending(fx.service, fx.dashboard, accountId)

    // Act
    await fx.command({
      type: 'categoryRecolor',
      categoryId: work,
      color: 'violet',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard).Work).toBe('violet')
  })

  test('a re-edit during send keeps the newer value when a conflict receipt arrives (EA5)', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webRename(2, 'Server')
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'First',
    })
    // Derive against a stale view (the Dashboard has not been re-read), then freeze.
    await fx.service.reconcileCategories({
      accountId,
      displayEmail: null,
      categories: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
      ],
      deletions: [],
    })
    const [entry] = (await fx.service.categoryPending(16)).sendable
    const [sent] = await fx.service.markCategorySent(accountId, [
      entry!.operation.operationId,
    ])

    // Act: the user edits again while the request is in flight, then the conflict arrives.
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Second',
    })
    await fx.service.acceptCategoryReceipts(
      accountId,
      fx.dashboard.apply([sent!.wire!]).receipts,
    )

    // Assert
    const state = await fx.file.read()
    expect(state.categories.find((c) => c.id === work)?.name).toBe('Second')
    expect(state.binding?.base[work]?.name).toBe('Server')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Second: 'blue',
    })
  })

  test('local A to C plus dashboard B to C leaves one root named C and a Choose another name row (EA5)', async () => {
    // Arrange
    const fx = await createFixture({
      local: ['General', 'A', 'B'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'A'),
        remoteCategory(3, 'B'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({ type: 'categoryRename', categoryId: work, name: 'C' })
    fx.dashboard.webRename(3, 'C')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(Object.keys(localPaths(state)).sort()).toEqual(['A', 'C', 'General'])
    const rows = (await fx.service.syncDetails()).rows
    expect(rows).toEqual([
      expect.objectContaining({
        type: 'name-taken',
        macValue: 'C',
        actions: ['choose-another-name', 'keep-dashboard-value'],
      }),
    ])
  })

  test('an offline name swap converges through one renameSet (EA7)', async () => {
    // Arrange
    const fx = await createFixture({
      local: ['General', 'A', 'B'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'A'),
        remoteCategory(3, 'B'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const a = work
    const b = categoryUuid(3)
    await fx.command({ type: 'categoryRename', categoryId: a, name: 'tmp' })
    await fx.command({ type: 'categoryRename', categoryId: b, name: 'A' })
    await fx.command({ type: 'categoryRename', categoryId: a, name: 'B' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const dashboardNames = fx.dashboard.categories().map((c) => [c.id, c.name])
    expect(dashboardNames).toEqual([
      [1, 'General'],
      [2, 'B'],
      [3, 'A'],
    ])
    expect(
      fx.dashboard.applied().filter((op) => op.type === 'renameSet'),
    ).toHaveLength(1)
  })
})

describe('local category commands (C5, C16, C17, DA8, EA8)', () => {
  test.each([
    [
      'default rename',
      { type: 'categoryRename', categoryId: general, name: 'Home' },
      'default-locked',
    ],
    [
      'default reparent',
      { type: 'categoryReparent', categoryId: general, parentId: work },
      'default-locked',
    ],
    [
      'default delete',
      { type: 'categoryDelete', categoryId: general, destinationId: work },
      'default-locked',
    ],
    [
      'duplicate root name',
      {
        type: 'categoryCreate',
        categoryId: randomUUID(),
        name: 'Work',
        color: 'blue',
        parentId: null,
      },
      'name-taken-local',
    ],
    [
      'empty name',
      { type: 'categoryRename', categoryId: work, name: '   ' },
      'invalid-name',
    ],
    [
      '31 characters',
      { type: 'categoryRename', categoryId: work, name: 'x'.repeat(31) },
      'invalid-name',
    ],
    [
      'self parent',
      { type: 'categoryReparent', categoryId: work, parentId: work },
      'invalid-parent',
    ],
  ] as const)(
    'refuses %s with %s and queues nothing',
    async (_label, body, reason) => {
      // Arrange
      const fx = await createFixture()

      // Act
      const result = await refusal(fx.command(body))

      // Assert
      expect(result.reason).toBe(reason)
      expect(Object.keys((await fx.file.read()).categoryOutbox)).toEqual([])
    },
  )

  test('a third level is refused with invalid-parent', async () => {
    // Arrange
    const fx = await createFixture()
    const child = randomUUID()
    await fx.command({
      type: 'categoryCreate',
      categoryId: child,
      name: 'Kid',
      color: 'blue',
      parentId: work,
    })

    // Act
    const result = await refusal(
      fx.command({
        type: 'categoryCreate',
        categoryId: randomUUID(),
        name: 'Grandkid',
        color: 'blue',
        parentId: child,
      }),
    )

    // Assert
    expect(result.reason).toBe('invalid-parent')
  })

  test('a delete whose child would collide with a root name is refused with the child name (EA8)', async () => {
    // Arrange
    const fx = await createFixture()
    await fx.command({
      type: 'categoryCreate',
      categoryId: randomUUID(),
      name: 'Kid',
      color: 'blue',
      parentId: work,
    })
    await fx.command({
      type: 'categoryCreate',
      categoryId: randomUUID(),
      name: 'Kid',
      color: 'blue',
      parentId: null,
    })

    // Act
    const result = await refusal(
      fx.command({
        type: 'categoryDelete',
        categoryId: work,
        destinationId: general,
      }),
    )

    // Assert
    expect(result).toEqual({ reason: 'name-taken-local', detail: 'Kid' })
  })

  test('creating a category selects it and deleting one moves its writing to the destination', async () => {
    // Arrange
    const fx = await createFixture({ notes: { 2: 'Work notes' } })
    const created = randomUUID()

    // Act
    const afterCreate = await fx.command({
      type: 'categoryCreate',
      categoryId: created,
      name: 'Ideas',
      color: 'rose',
      parentId: null,
    })
    const afterDelete = await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })

    // Assert
    expect(afterCreate.selectedCategoryId).toBe(created)
    expect(afterDelete.drafts[general]!.rows.map((r) => r.text)).toContain(
      'Work notes',
    )
    expect(afterDelete.categoryMoves[work]).toBe(general)
  })

  // Value: protects=the note that somebody writes in; fails_when=a category that is made in Settings takes its place in LiveEditor; no_claim=the button that opens the new one.
  test('a category that is made in the background leaves the open note open', async () => {
    // Arrange
    const fx = await createFixture({ notes: { 2: 'Work notes' } })
    const before = await fx.command({ type: 'select', categoryId: work })
    const created = randomUUID()

    // Act
    const after = await fx.command({
      type: 'categoryCreate',
      categoryId: created,
      name: 'Ideas',
      color: 'rose',
      parentId: null,
      isInBackground: true,
    })

    // Assert
    expect(before.selectedCategoryId).toBe(work)
    expect(after.selectedCategoryId).toBe(work)
    expect(after.drafts[created]!.rows.map((row) => row.text)).toEqual([''])
  })
})

describe('local delete and its dashboard outcomes (D4, EA8)', () => {
  /** Syncs a parent with a child, then deletes the parent locally and derives the delete. */
  async function deleteParentFixture() {
    const fx = await createFixture({
      local: ['General', 'Parent'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Parent'),
        remoteCategory(3, 'Kid', { parentId: 2 }),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    return fx
  }

  test('deleting a parent offline deletes it on the Dashboard and promotes its child without a reparent', async () => {
    // Arrange
    const fx = await deleteParentFixture()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Kid: 'blue',
    })
    expect(fx.dashboard.applied().map((op) => op.type)).toEqual(['delete'])
    expect(localPaths(await fx.file.read())).toEqual({
      General: 'blue',
      Kid: 'blue',
    })
  })

  test('a dashboard delete-blocked keeps the local delete, lists Rename child, and is not regenerated after refreshes and a relaunch', async () => {
    // Arrange
    const fx = await deleteParentFixture()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Kid') // a root named Kid appears before the delete is sent
    await sendPending(fx.service, fx.dashboard, accountId)

    // Act
    await runPass(fx.service, fx.dashboard, accountId)
    await runPass(fx.service, fx.dashboard, accountId)
    const relaunched = fx.reopen()
    await runPass(relaunched, fx.dashboard, accountId)

    // Assert
    expect(
      fx.dashboard.applied().filter((op) => op.type === 'delete'),
    ).toHaveLength(0)
    const [row] = (await relaunched.syncDetails()).rows
    expect(row).toMatchObject({
      type: 'delete-blocked',
      categoryPath: 'Parent',
      childName: 'Kid',
      actions: ['choose-another-name', 'keep-dashboard-value'],
    })
    expect((await fx.file.read()).categories.some((c) => c.id === work)).toBe(
      false,
    )

    // Act: Rename "Kid" retries the delete.
    await relaunched.execute({
      type: 'syncDetailAction',
      commandId: randomUUID(),
      rowId: row!.id,
      action: 'choose-another-name',
      name: 'Kid2',
    })
    await runUntilSettled(relaunched, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Kid: 'blue',
      Kid2: 'blue',
    })
  })

  test('keeping a category on the Dashboard restores it empty on this Mac after a blocked deletion', async () => {
    // Arrange
    const fx = await deleteParentFixture()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Kid')
    await sendPending(fx.service, fx.dashboard, accountId)
    const [row] = (await fx.service.syncDetails()).rows

    // Act
    await fx.command({
      type: 'syncDetailAction',
      rowId: row!.id,
      action: 'keep-dashboard-value',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    const readded = state.categories.find((c) => c.name === 'Parent')
    expect(readded?.id).not.toBe(work)
    expect(state.binding?.serverCategoryIds[readded!.id]).toBe(2)
    expect(state.drafts[readded!.id]!.rows.map((r) => r.text)).toEqual([''])
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })
})

describe('mirroring dashboard deletions (D4, EA11c)', () => {
  test('a dashboard delete with no draft removes the category, records the destination and promotes children', async () => {
    // Arrange
    const fx = await createFixture({
      local: ['General', 'Parent'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Parent'),
        remoteCategory(3, 'Kid', { parentId: 2 }),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categoryMoves[work]).toBe(general)
    expect(localPaths(state)).toEqual({ General: 'blue', Kid: 'blue' })
  })

  test('a dashboard delete of a category with draft text keeps a removed recovery entry with the suggested destination', async () => {
    // Arrange
    const fx = await createFixture({ notes: { 2: 'Do not lose me' } })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categories.find((c) => c.id === work)).toMatchObject({
      removed: true,
    })
    expect(state.drafts[work]!.rows.map((r) => r.text)).toEqual([
      'Do not lose me',
    ])
    expect(state.binding?.deletionReceipts[work]).toBe(general)
  })

  test('a chain that ends at a category the account no longer has falls back to the default with a History entry', async () => {
    // Arrange
    const fx = await createFixture({
      local: ['General', 'Work', 'Old'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Old'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webDelete(3, 2)
    fx.dashboard.webDelete(2, 99) // chain: Old -> Work -> 99 (unknown)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categoryMoves[categoryUuid(3)]).toBe(general)
    expect(
      (await fx.service.syncDetails()).history.map((item) => item.kind),
    ).toContain('server-delete-unknown-destination')
  })

  test('a cyclic deletion chain terminates and falls back to the default category', async () => {
    // Arrange
    const fx = await createFixture({
      local: ['General', 'Work'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webDelete(2, 5)
    fx.dashboard.webDelete(5, 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.file.read()).categoryMoves[work]).toBe(general)
    expect(
      (await fx.service.syncDetails()).history.map((item) => item.kind),
    ).toContain('server-delete-cycle')
  })
})

describe('delivery safety (EA3, EA4, EA16)', () => {
  test('a lost response is recovered from the stored receipt without a second server write', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRecolor',
      categoryId: work,
      color: 'violet',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    const [queued] = (await fx.service.categoryPending(16)).sendable
    fx.dashboard.loseResponseFor.add(queued!.operation.operationId)

    // Act
    await runPass(fx.service, fx.dashboard, accountId)
    expect((await fx.service.categoryPending(16)).uncertain).toHaveLength(1)
    await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    expect(
      fx.dashboard.applied().filter((op) => op.type === 'recolor'),
    ).toHaveLength(1)
    expect((await fx.service.categoryPending(16)).uncertain).toHaveLength(0)
    expect(dashboardPaths(fx.dashboard).Work).toBe('violet')
  })

  test('three unanswered receipt lookups show Waiting for the Dashboard to confirm a change and block only dependents', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRecolor',
      categoryId: work,
      color: 'violet',
    })
    await fx.command({
      type: 'categoryRecolor',
      categoryId: general,
      color: 'rose',
    })
    await runPass(fx.service, fx.dashboard, accountId) // both applied, quiet
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Projects',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.setOffline(true)
    const [entry] = (await fx.service.categoryPending(16)).sendable
    await fx.service.markCategorySent(accountId, [entry!.operation.operationId])

    // Act
    for (let i = 0; i < 3; i++)
      await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.syncDetails()).rows).toEqual([
      expect.objectContaining({
        type: 'waiting-confirm',
        categoryPath: 'Projects',
        actions: [],
      }),
    ])
    // An unrelated category's edit still sends once the network is back.
    fx.dashboard.setOffline(false)
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'rose',
      Projects: 'violet',
    })
  })

  test('a frozen payload is resent byte-identically even after its binding entry was removed', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Projects',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    const [queued] = (await fx.service.categoryPending(16)).sendable
    const [sent] = await fx.service.markCategorySent(accountId, [
      queued!.operation.operationId,
    ])
    const firstBytes = JSON.stringify(sent!.wire)

    // Act: the binding forgets the category, then the entry is read again for a retry.
    await fx.file.update((current) => {
      const next = structuredClone(current)
      delete next.binding!.serverCategoryIds[work]
      next.revision++
      return next
    })
    const [again] = (await fx.service.categoryPending(16)).uncertain

    // Assert
    expect(JSON.stringify(again!.wire)).toBe(firstBytes)
  })

  test('a receipt for an unknown operation id is ignored while the matching receipt applies', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Projects',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    const [queued] = (await fx.service.categoryPending(16)).sendable
    const [sent] = await fx.service.markCategorySent(accountId, [
      queued!.operation.operationId,
    ])
    const receipts = fx.dashboard.apply([sent!.wire!]).receipts

    // Act
    await fx.service.acceptCategoryReceipts(accountId, [
      ...receipts,
      {
        kind: 'category',
        operationId: randomUUID(),
        result: 'applied',
        serverId: 2,
      },
    ])

    // Assert
    const state = await fx.file.read()
    expect(state.binding?.base[work]?.name).toBe('Projects')
    expect(Object.keys(state.categoryOutbox)).toEqual([])
  })
})

// Value: protects=the mark stays with its category on this Mac through a restart and a sync;
// fails_when=it is lost, reaches the Dashboard as a change, or lands on a missing category; no_claim=the real server.
describe('categories for notes', () => {
  test('a category stays for notes after a restart and after the Dashboard renames it', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Act
    await fx.command({
      type: 'categorySetNotesOnly',
      categoryId: work,
      notesOnly: true,
    })
    // A new file object knows only what is on disk, as after a restart.
    const reopenedFile = fx.openFile()
    const atRestart = await reopenedFile.read()
    fx.dashboard.webRename(2, 'Office')
    await runUntilSettled(
      new WorkspaceService(reopenedFile),
      fx.dashboard,
      accountId,
    )

    // Assert
    expect(atRestart.categories.map(({ notesOnly }) => notesOnly)).toEqual([
      false,
      true,
    ])
    const state = await reopenedFile.read()
    expect(
      state.categories.map(({ name, notesOnly }) => [name, notesOnly]),
    ).toEqual([
      ['General', false],
      ['Office', true],
    ])
  })

  test('marking the default category sends nothing to the Dashboard', async () => {
    // Arrange
    const fx = await createFixture()
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Act
    const state = await fx.command({
      type: 'categorySetNotesOnly',
      categoryId: general,
      notesOnly: true,
    })

    // Assert
    expect(state.categories[0]?.notesOnly).toBe(true)
    expect(state.categories[0]?.fieldRevisions).toEqual({
      name: 0,
      color: 0,
      parentLocalId: 0,
    })
    expect(state.categoryOutbox).toEqual({})
  })

  test('a deleted category cannot be marked for notes', async () => {
    // Arrange
    const fx = await createFixture()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })

    // Act
    const refused = await refusal(
      fx.command({
        type: 'categorySetNotesOnly',
        categoryId: work,
        notesOnly: true,
      }),
    )

    // Assert
    expect(refused.reason).toBe('category-unavailable')
  })
})

// Value: protects=one category for one press of Create; fails_when=a repeated command makes a second one, or "For notes" is lost; no_claim=when the form sends it again.
test('a new category for notes is made once, also when its command comes twice', async () => {
  // Arrange
  const { service, file } = await createFixture()
  const create = {
    type: 'categoryCreate',
    commandId: randomUUID(),
    categoryId: '00000000-0000-4000-8000-0000000000c9',
    name: 'Diary',
    color: 'green',
    parentId: null,
    notesOnly: true,
  }

  // Act
  await service.execute(create)
  await service.execute(create)

  // Assert
  const { categories } = await file.read()
  expect(categories.filter(({ name }) => name === 'Diary')).toMatchObject([
    { id: '00000000-0000-4000-8000-0000000000c9', notesOnly: true },
  ])
})

describe('a category that is made again with the name of an old one (#370)', () => {
  const again = categoryUuid(50)
  const home = categoryUuid(51)

  /** A Mac that has synced Work and is used offline now. The dashboard applies each request in its order. */
  async function startSynced(remote?: EditorCategory[]) {
    const fx = await createFixture(remote && { remote })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    return fx
  }

  /** Makes a category and writes in its note. */
  async function write(
    fx: Awaited<ReturnType<typeof createFixture>>,
    { id, name, text }: { id: string; name: string; text: string },
  ): Promise<void> {
    await fx.command({
      type: 'categoryCreate',
      categoryId: id,
      name,
      color: 'green',
      parentId: null,
    })
    await fx.command({
      type: 'save',
      categoryId: id,
      baseRevision: 0,
      rows: [{ id: randomUUID(), text }],
    })
  }

  const noteOf = (state: OfflineWorkspace, id: string): string | undefined =>
    state.drafts[id]?.rows.map((row) => row.text).join('\n')

  test('keeps its note after the old one was deleted', async () => {
    // Arrange
    const fx = await startSynced()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(state.selectedCategoryId).toBe(again)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('stays apart from the old one that got another name', async () => {
    // Arrange
    const fx = await startSynced()
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Jobs',
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(noteOf(state, work)).toBe('')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Jobs: 'blue',
      Work: 'green',
    })
  })

  test('keeps its note when more changes wait than one request takes', async () => {
    // Arrange
    const fx = await startSynced()
    for (let number = 1; number <= 15; number++)
      await fx.command({
        type: 'categoryCreate',
        categoryId: categoryUuid(60 + number),
        name: `Place ${number}`,
        color: 'blue',
        parentId: null,
      })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(Object.keys(dashboardPaths(fx.dashboard))).toHaveLength(17)
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('keeps its note when the old one was deleted into another new category', async () => {
    // Arrange
    const fx = await startSynced()
    await write(fx, { id: home, name: 'Home', text: 'Water the plants' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(noteOf(state, home)).toBe('Water the plants')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Home: 'green',
      Work: 'green',
    })
    expect(fx.dashboard.deletions()).toHaveLength(1)
  })

  test('waits with its note while the dashboard refuses the deletion, and arrives after the person has decided', async () => {
    // Arrange: Books would become a main category, and the website has made one with this name.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webCreate('Books')
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const waiting = await fx.file.read()
    await fx.command({
      type: 'syncDetailAction',
      rowId: `${work}:delete`,
      action: 'choose-another-name',
      name: 'Reading',
    })
    await runUntilSettled(fx.reopen(), fx.dashboard, accountId)

    // Assert
    expect(noteOf(waiting, again)).toBe('Call Ada')
    expect(
      (await fx.service.syncDetails()).rows.map(({ type }) => type),
    ).toEqual([])
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Reading: 'blue',
      Books: 'blue',
      Work: 'green',
    })
  })

  test('sends nothing in ten more passes while the dashboard refuses the deletion', async () => {
    // Arrange
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webCreate('Books')
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const asked = fx.dashboard.requestCount()

    // Act
    for (let pass = 0; pass < 10; pass++)
      await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.requestCount()).toBe(asked)
  })

  test('goes on as the old one when the old one was deleted into it', async () => {
    // Arrange: the deletion needs the new category on the dashboard, and that one needs the name.
    const fx = await startSynced()
    await write(fx, { id: again, name: 'Plans', text: 'Call Ada' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: again,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: again,
      name: 'Work',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
    })
    expect(state.binding?.serverCategoryIds[again]).toBe(2)
    expect(state.categoryOutbox).toEqual({})
  })

  test('two that were deleted into each other’s new namesake both keep their notes, and the sync comes to rest', async () => {
    // Arrange
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const oldHome = (await fx.file.read()).categories.find(
      (category) => category.name === 'Home',
    )!.id
    await write(fx, { id: again, name: 'First', text: 'Call Ada' })
    await write(fx, { id: home, name: 'Second', text: 'Water the plants' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: oldHome,
      destinationId: again,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: again,
      name: 'Work',
    })
    await fx.command({ type: 'categoryRename', categoryId: home, name: 'Home' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const asked = fx.dashboard.requestCount()
    await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(noteOf(state, home)).toBe('Water the plants')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Home: 'green',
      Work: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(fx.dashboard.requestCount()).toBe(asked)
  })

  test('keeps its note when 0.37.0 has sent it before the deletion and the answer comes after the update', async () => {
    // Arrange: both changes are on their way, in the order of 0.37.0.
    const fx = await startSynced()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    const create = {
      operationId: categoryUuid(70),
      type: 'create' as const,
      name: 'Work',
      color: 'green' as const,
    }
    const remove = { operationId: categoryUuid(71), type: 'delete' as const }
    await fx.file.update((state) => ({
      ...state,
      categoryOutbox: {
        [create.operationId]: {
          operation: {
            ...create,
            localId: again,
            parentLocalId: null,
            isDefault: false,
          },
          wire: { ...create, parentId: null },
          state: 'sent',
          receiptQueries: 0,
          frozenRevisions: [],
        },
        [remove.operationId]: {
          operation: {
            ...remove,
            localId: work,
            destinationLocalId: general,
          },
          wire: { ...remove, serverId: 2, destinationId: 1 },
          state: 'sent',
          receiptQueries: 0,
          frozenRevisions: [{ localId: work, field: 'delete', revision: 0 }],
        },
      },
    }))
    fx.dashboard.apply([
      { ...create, parentId: null },
      { ...remove, serverId: 2, destinationId: 1 },
    ])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(state.selectedCategoryId).toBe(again)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('the open category that the website deletes into one that was deleted here leads to General', async () => {
    // Arrange
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const open = (await fx.file.read()).categories.find(
      (category) => category.name === 'Home',
    )!.id
    await fx.command({ type: 'select', categoryId: open })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webDelete(3, 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.selectedCategoryId).toBe(general)
    expect(localPaths(state)).toEqual({ General: 'blue' })
  })

  test('goes up with its subcategory when the old one was deleted into that subcategory', async () => {
    // Arrange: the deletion needs Calls, Calls needs its main category, and that one needs the name.
    const fx = await startSynced()
    await write(fx, { id: again, name: 'Plans', text: 'Call Ada' })
    await fx.command({
      type: 'categoryCreate',
      categoryId: home,
      name: 'Calls',
      color: 'blue',
      parentId: again,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: again,
      name: 'Work',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
      'Work/Calls': 'blue',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('a deletion into a category that the website has deleted goes where its lines went', async () => {
    // Arrange: Work has writing, so it stays on this Mac until the person moves it.
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
      ],
      notes: { 2: 'Call Ada' },
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const old = (await fx.file.read()).categories.find(
      (category) => category.name === 'Home',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: old,
      destinationId: work,
    })
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 2, destinationId: 1 },
      { sourceId: 3, destinationId: 1 },
    ])
    expect(noteOf(await fx.file.read(), work)).toBe('Call Ada')
  })

  test('a deletion into a category whose writing was moved on goes there, and not where the website once sent it', async () => {
    // Arrange: the website has deleted Work into General, and the person has moved its writing into Garden.
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
        remoteCategory(4, 'Garden'),
      ],
      notes: { 2: 'Call Ada' },
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const idOf = async (name: string): Promise<string> =>
      (await fx.file.read()).categories.find(
        (category) => category.name === name,
      )!.id
    const garden = await idOf('Garden')
    const old = await idOf('Home')
    fx.dashboard.webDelete(2, 1)
    await runPass(fx.service, fx.dashboard, accountId)
    fx.dashboard.setOffline(true)
    await fx.file.update((state) => ({
      ...state,
      categories: state.categories.filter(({ id }) => id !== old),
      drafts: Object.fromEntries(
        Object.entries(state.drafts).filter(([id]) => id !== old),
      ),
      categoryMoves: { ...state.categoryMoves, [old]: work },
    }))
    await fx.command({
      type: 'moveCategory',
      sourceId: work,
      destinationId: garden,
    })

    // Act
    fx.dashboard.setOffline(false)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.deletions()).toContainEqual({
      sourceId: 3,
      destinationId: 4,
    })
  })

  test('an old line of a category that the website deletes into one that was deleted here follows the website', async () => {
    // Arrange: Home went into Work here, and the website had deleted Work into General before.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(3, 'Home'),
      remoteCategory(4, 'Garden'),
      remoteCategory(5, 'Books'),
    ])
    const idOf = async (name: string): Promise<string> =>
      (await fx.file.read()).categories.find(
        (category) => category.name === name,
      )!.id
    const [books, garden, old] = [
      await idOf('Books'),
      await idOf('Garden'),
      await idOf('Home'),
    ]
    const lineId = categoryUuid(80)
    const gone = categoryUuid(81)
    await fx.file.update((state) => ({
      ...state,
      categories: state.categories.filter(({ id }) => id !== old),
      categoryMoves: { [old]: gone, [gone]: garden },
      binding: { ...state.binding!, deletionReceipts: { [gone]: general } },
      retiredCompletions: {
        [lineId]: {
          completedAt: 1_700_000_000_000,
          originalCompletedAt: 1_700_000_000_000,
          originalCategoryId: books,
          categoryId: books,
          timezone: 'Asia/Tokyo',
          cancelled: false,
          revision: 1,
          remoteRevision: 1,
          title: 'Report',
          rawText: 'Report',
        },
      },
    }))
    fx.dashboard.webDelete(5, 3)

    // Act
    await runPass(fx.service, fx.dashboard, accountId)

    // Assert: this Mac has sent Home into Garden, where the writing of Work is. So the website has the line there.
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 5, destinationId: 3 },
      { sourceId: 3, destinationId: 4 },
    ])
    const { completions } = await fx.service.undoable({ offset: 0, limit: 10 })
    expect(
      completions.map(({ title, categoryId }) => [title, categoryId]),
    ).toEqual([['Report', garden]])
  })

  test('two categories that were deleted into each other, here and on the website, do not stop the sync', async () => {
    // Arrange: Home has writing, so it stays on this Mac until the person moves it.
    const fx = await createFixture({
      local: ['General', 'Work', 'Home'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
      ],
      notes: { 3: 'Water the plants' },
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: categoryUuid(3),
    })
    fx.dashboard.webDelete(3, 2)
    await write(fx, { id: again, name: 'Garden', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, categoryUuid(3))).toBe('Water the plants')
    expect(dashboardPaths(fx.dashboard)).toMatchObject({ Garden: 'green' })
  })

  test('waits for two others that need each other, until the person has chosen another name for one', async () => {
    // Arrange: Plans becomes Home with the old Home inside, and Work is deleted into it.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const oldHome = (await fx.file.read()).categories.find(
      (category) => category.name === 'Home',
    )!.id
    await write(fx, { id: home, name: 'Plans', text: 'Water the plants' })
    await fx.command({
      type: 'categoryReparent',
      categoryId: oldHome,
      parentId: home,
    })
    await fx.command({ type: 'categoryRename', categoryId: home, name: 'Home' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const asked = (await fx.service.syncDetails()).rows
    const waiting = await fx.file.read()
    await fx.command({
      type: 'syncDetailAction',
      rowId: `${home}:name`,
      action: 'choose-another-name',
      name: 'House',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert: the website would make the two Homes one, so the Mac asks.
    expect(asked).toMatchObject([
      {
        type: 'name-taken',
        categoryPath: 'Home',
        macValue: 'Home',
        actions: ['choose-another-name'],
      },
    ])
    expect(noteOf(waiting, home)).toBe('Water the plants')
    expect(noteOf(waiting, again)).toBe('Call Ada')
    const state = await fx.file.read()
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      House: 'green',
      'House/Home': 'blue',
      Work: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(noteOf(state, home)).toBe('Water the plants')
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(state.binding?.serverCategoryIds[again]).not.toBe(2)
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 2, destinationId: state.binding?.serverCategoryIds[home] },
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a deletion that 0.37.0 had not sent yet still happens when the answer comes after the update', async () => {
    // Arrange: the new Work was sent and taken for the old one, and the deletion waits for the next request.
    const fx = await startSynced()
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    const create = {
      operationId: categoryUuid(70),
      type: 'create' as const,
      name: 'Work',
      color: 'green' as const,
    }
    await fx.file.update((state) => ({
      ...state,
      categoryOutbox: {
        [create.operationId]: {
          operation: {
            ...create,
            localId: again,
            parentLocalId: null,
            isDefault: false,
          },
          wire: { ...create, parentId: null },
          state: 'sent',
          receiptQueries: 0,
          frozenRevisions: [],
        },
      },
    }))
    fx.dashboard.apply([{ ...create, parentId: null }])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 2, destinationId: 1 },
    ])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
    })
  })

  test('a new subcategory goes up right after its new main category', async () => {
    // Arrange
    const fx = await startSynced()
    await write(fx, { id: again, name: 'Plans', text: 'Call Ada' })
    await fx.command({
      type: 'categoryCreate',
      categoryId: home,
      name: 'Calls',
      color: 'blue',
      parentId: again,
    })

    // Act: one pass, as when the connection is lost again afterwards.
    await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toMatchObject({
      Plans: 'green',
      'Plans/Calls': 'blue',
    })
  })

  test('a new category keeps its note when the website gives its name to the old one, whose deletion is on its way', async () => {
    // Arrange: the deletion waits for Home, and the new Work is on its way when Projects is renamed.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Projects'),
    ])
    const projects = (await fx.file.read()).categories.find(
      (category) => category.name === 'Projects',
    )!.id
    const unused = (await fx.file.read()).categories.find(
      (category) => category.name === 'Work',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: unused,
      destinationId: general,
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await write(fx, { id: home, name: 'Home', text: 'Water the plants' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: projects,
      destinationId: home,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })

    // Act
    fx.dashboard.webRename(2, 'Work')
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert: somebody gave the old one a name, so it stays (#364). The Mac asks about the new one.
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(noteOf(state, home)).toBe('Water the plants')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Home: 'green',
      Work: 'blue',
    })
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${again}:name`, type: 'name-taken' },
    ])
  })

  test('an Undo in a category that both sides have deleted reaches the website', async () => {
    // Arrange: Home keeps its writing here. Books has an Undo that was not sent yet.
    const fx = await createFixture({
      local: ['General', 'Work', 'Home', 'Books'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
        remoteCategory(4, 'Books'),
      ],
      notes: { 3: 'Water the plants' },
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const [toHome, books, lineId] = [
      categoryUuid(3),
      categoryUuid(4),
      categoryUuid(80),
    ]
    await fx.file.update((state) => ({
      ...state,
      completions: {
        [lineId]: {
          id: lineId,
          categoryId: books,
          originalCategoryId: books,
          title: 'Report',
          rawText: 'Report',
          lineId: categoryUuid(81),
          lineIndex: 0,
          completedAt: 1_700_000_000_000,
          originalCompletedAt: 1_700_000_000_000,
          timezone: 'Asia/Tokyo',
          revision: 2,
          undoUntil: 0,
          cancelled: true,
          restored: true,
          clearAfter: null,
          cleared: true,
          remote: {
            completionId: lineId,
            revision: 1,
            cancelled: false,
            categoryId: books,
            title: 'Report',
            completedAt: 1_700_000_000_000,
          },
        },
      },
    }))
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: toHome,
    })
    fx.dashboard.webDelete(4, 2)
    fx.dashboard.webDelete(3, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.pendingWork(10)).sendable).toBe(1)
    expect((await fx.file.read()).completions[lineId]?.categoryId).toBe(general)
  })

  test('keeps its note after exactly 1,000 deletions, each into the next category', async () => {
    // Arrange
    const fx = await startSynced()
    const passed = Array.from({ length: 999 }, (_, index) =>
      categoryUuid(5000 + index),
    )
    await fx.file.update((state) => ({
      ...state,
      selectedCategoryId: general,
      categories: state.categories.filter(({ id }) => id !== work),
      drafts: { [general]: state.drafts[general]! },
      categoryMoves: Object.fromEntries(
        [work, ...passed].map((id, index) => [id, passed[index] ?? general]),
      ),
    }))
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(noteOf(await fx.file.read(), again)).toBe('Call Ada')
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 2, destinationId: 1 },
    ])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'green',
    })
  })

  test('a new subcategory stays apart from an old one of its name whose main category was replaced', async () => {
    // Arrange: Plans with a new Calls takes the place of Work, and the old Calls gets another name.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Calls', { parentId: 2 }),
    ])
    const oldCalls = (await fx.file.read()).categories.find(
      (category) => category.name === 'Calls',
    )!.id
    await fx.command({
      type: 'save',
      categoryId: oldCalls,
      baseRevision: 0,
      rows: [{ id: randomUUID(), text: 'Water the plants' }],
    })
    // With 15 more, the new name of the old Calls comes with the second request only.
    for (let number = 1; number <= 15; number++)
      await fx.command({
        type: 'categoryCreate',
        categoryId: categoryUuid(60 + number),
        name: `Place ${number}`,
        color: 'blue',
        parentId: null,
      })
    await write(fx, { id: again, name: 'Plans', text: 'Buy tea' })
    await fx.command({
      type: 'categoryCreate',
      categoryId: home,
      name: 'Calls',
      color: 'green',
      parentId: again,
    })
    await fx.command({
      type: 'save',
      categoryId: home,
      baseRevision: 0,
      rows: [{ id: randomUUID(), text: 'Call Ada' }],
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: oldCalls,
      name: 'Old Calls',
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: again,
      name: 'Work',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, home)).toBe('Call Ada')
    expect(noteOf(state, oldCalls)).toBe('Water the plants')
    expect(dashboardPaths(fx.dashboard)).toMatchObject({
      Work: 'green',
      'Work/Calls': 'green',
      'Old Calls': 'blue',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('a deletion that the website refused for its destination happens when the destination is there again', async () => {
    // Arrange: Garden is gone when the deletion arrives, and comes back before the Mac asks again.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Garden'),
    ])
    const garden = (await fx.file.read()).categories.find(
      (category) => category.name === 'Garden',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: garden,
    })
    await fx.file.update((state) => ({
      ...state,
      binding: {
        ...state.binding!,
        declined: {
          [work]: {
            delete: {
              kind: 'invalid-parent',
              localValue: garden,
              serverValue: null,
            },
          },
        },
      },
    }))
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 2, destinationId: 3 },
    ])
    expect(noteOf(await fx.file.read(), again)).toBe('Call Ada')
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
      Work: 'green',
    })
  })

  test('a change that waits keeps its id while nothing about it changes, also when another one is made', async () => {
    // Arrange: the website cannot be reached, so the change stays in the queue.
    const fx = await startSynced()
    fx.dashboard.setOffline(true)
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Jobs',
    })
    const merge = async (): Promise<Record<string, string>> => {
      await fx.service.reconcileCategories({
        ...fx.dashboard.bootstrap(accountId),
        displayEmail: null,
      })
      return Object.fromEntries(
        Object.entries((await fx.file.read()).categoryOutbox).map(
          ([id, { operation }]) => [operation.type, id],
        ),
      )
    }

    // Act
    const first = await merge()
    await write(fx, { id: again, name: 'Garden', text: 'Call Ada' })
    const second = await merge()

    // Assert
    expect(Object.keys(first)).toEqual(['rename'])
    expect(Object.keys(second)).toEqual(['create', 'rename'])
    expect(second.rename).toBe(first.rename)
  })

  test('a new category that got another name meanwhile does not go into the one that the website has under its first name', async () => {
    // Arrange: the website gives "Old" the name of the new category right before the request, and the answer is lost.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Old'),
    ])
    await write(fx, { id: home, name: 'Books', text: 'Water the plants' })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(2, 'Books')
    for (const id of Object.keys((await fx.file.read()).categoryOutbox))
      fx.dashboard.loseResponseFor.add(id)
    await sendPending(fx.service, fx.dashboard, accountId).catch(() => {})
    await fx.command({
      type: 'categoryRename',
      categoryId: home,
      name: 'Garden',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(dashboardPaths(fx.dashboard)).toMatchObject({
      Books: 'blue',
      Garden: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(noteOf(state, home)).toBe('Water the plants')
  })

  test('a new category asks for another name when the website gives the old one its name back', async () => {
    // Arrange: Work is Garden now, and there is a new Work. The website makes a Garden of its own meanwhile.
    const fx = await startSynced()
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Garden',
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    fx.dashboard.webCreate('Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'name-taken', macValue: 'Garden', dashboardValue: 'Work' },
      { type: 'name-taken', categoryPath: 'Work', macValue: 'Work' },
    ])
  })

  test('the Mac asks about a deletion that cannot go, also when a new category stands inside one that waits for it', async () => {
    // Arrange: Work is deleted and made again with Calls inside. The website makes a Books of its own meanwhile.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    await fx.command({
      type: 'categoryCreate',
      categoryId: home,
      name: 'Calls',
      color: 'green',
      parentId: again,
    })
    fx.dashboard.webCreate('Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(noteOf(await fx.file.read(), again)).toBe('Call Ada')
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked' },
    ])
  })

  test('a move into a new category stays when the website refuses the deletion of the old main category', async () => {
    // Arrange: the website makes a Books of its own right before the request arrives.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    const books = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Books',
    )!.id
    await write(fx, { id: home, name: 'Archive', text: 'Call Ada' })
    await fx.command({
      type: 'categoryReparent',
      categoryId: books,
      parentId: home,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Books')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categories.find(({ id }) => id === books)?.parentId).toBe(home)
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Archive: 'green',
      'Archive/Books': 'blue',
      Books: 'blue',
    })
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a new category stays when the old one of its name is deleted on the website before the next request', async () => {
    // Arrange: Work is deleted into Plans, and Plans is Work now. The connection breaks after the list has come.
    const fx = await startSynced()
    await fx.command({
      type: 'categoryCreate',
      categoryId: home,
      name: 'Plans',
      color: 'blue',
      parentId: null,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await fx.command({ type: 'categoryRename', categoryId: home, name: 'Work' })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(localPaths(await fx.file.read())).toEqual({
      General: 'blue',
      Work: 'blue',
    })
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Work: 'blue',
    })
  })

  test('the Mac asks about a deletion whose destination came back, when another category keeps it from going now', async () => {
    // Arrange: an answer said that Garden was gone. Garden is back, and the website has a Books of its own.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Garden'),
    ])
    const garden = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Garden',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: garden,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    await fx.file.update((state) => ({
      ...state,
      binding: {
        ...state.binding!,
        declined: {
          [work]: {
            delete: {
              kind: 'invalid-parent',
              localValue: garden,
              serverValue: null,
            },
          },
        },
      },
    }))
    fx.dashboard.webCreate('Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked', childName: 'Books' },
    ])
  })

  test('nothing is asked when the website already has the place that the Mac wants', async () => {
    // Arrange: the website moves Books to the top right before the request of the Mac arrives.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await write(fx, { id: home, name: 'Archive', text: 'Call Ada' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 3,
        parentId: null,
        expected: { parentId: 2 },
      },
    ])

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Archive: 'green',
      Books: 'blue',
    })
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a late answer for one old category does not give its id to a new one that waits for another', async () => {
    // Arrange: 0.37.0 sent the new Work, and the website took it for the old one. The answer was lost.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const oldHome = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Home',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await fx.command({
      type: 'categoryCreate',
      categoryId: again,
      name: 'Work',
      color: 'blue',
      parentId: null,
    })
    const create = {
      operationId: categoryUuid(70),
      type: 'create' as const,
      name: 'Work',
      color: 'blue' as const,
    }
    await fx.file.update((state) => ({
      ...state,
      categoryOutbox: {
        [create.operationId]: {
          operation: {
            ...create,
            localId: again,
            parentLocalId: null,
            isDefault: false,
          },
          wire: { ...create, parentId: null },
          state: 'sent',
          receiptQueries: 0,
          frozenRevisions: [],
        },
      },
    }))
    fx.dashboard.apply([{ ...create, parentId: null }])
    // The new Work is Home now, and the old Home went into it. The website deletes the old Work.
    await fx.command({
      type: 'categoryDelete',
      categoryId: oldHome,
      destinationId: again,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: again,
      name: 'Home',
    })
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categories.some(({ id }) => id === again)).toBe(true)
    expect(localPaths(state)).toEqual({ General: 'blue', Home: 'blue' })
    expect(dashboardPaths(fx.dashboard)).toEqual(localPaths(state))
  })

  test('a name that is given while a request is on its way is not lost to a change of the website', async () => {
    // Arrange: a new subcategory keeps the rename in the queue for a second request.
    const fx = await startSynced()
    await write(fx, { id: home, name: 'Projects', text: 'Call Ada' })
    await fx.command({
      type: 'categoryCreate',
      categoryId: again,
      name: 'Books',
      color: 'green',
      parentId: home,
    })
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'First',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(2, 'Server')
    const { sendable } = await fx.service.categoryPending(16)
    const sent = await fx.service.markCategorySent(
      accountId,
      sendable.map(({ operation }) => operation.operationId),
    )
    await fx.command({
      type: 'categoryRename',
      categoryId: work,
      name: 'Second',
    })
    await fx.service.acceptCategoryReceipts(
      accountId,
      fx.dashboard.apply(sent.map(({ wire }) => wire!)).receipts,
    )

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    const isHere = state.categories.some(({ name }) => name === 'Second')
    const { rows } = await fx.service.syncDetails()
    expect(isHere || rows.some(({ macValue }) => macValue === 'Second')).toBe(
      true,
    )
  })

  test('the Mac asks when another device has moved a category into one that this Mac does not know yet', async () => {
    // Arrange: both move Books right after this Mac has read the list.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    const books = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Books',
    )!.id
    await fx.command({
      type: 'categoryReparent',
      categoryId: books,
      parentId: null,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 3,
        parentId: fx.dashboard.webCreate('Archive'),
        expected: { parentId: 2 },
      },
    ])

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'conflict', field: 'parentLocalId' },
    ])
  })

  test('while the Mac asks for another name, it also tells about a deletion that cannot go', async () => {
    // Arrange: the old Home goes into the new Home. Work is deleted, and the website makes a Books of its own.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Home'),
    ])
    const oldHome = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Home',
    )!.id
    await write(fx, { id: home, name: 'Plans', text: 'Water the plants' })
    await fx.command({
      type: 'categoryReparent',
      categoryId: oldHome,
      parentId: home,
    })
    await fx.command({ type: 'categoryRename', categoryId: home, name: 'Home' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webCreate('Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const { rows } = await fx.service.syncDetails()
    expect(rows.map(({ type }) => type).sort()).toEqual([
      'delete-blocked',
      'name-taken',
    ])
  })

  test('an old category that cannot move because of a new subcategory there stays in the list, and the new one asks', async () => {
    // Arrange: Work goes into Home, and there is a new Work. The website makes Sub in the old Work meanwhile.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const oldHome = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Home',
    )!.id
    await fx.command({
      type: 'categoryReparent',
      categoryId: work,
      parentId: oldHome,
    })
    await write(fx, { id: again, name: 'Work', text: 'Call Ada' })
    fx.dashboard.webCreate('Sub', 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categories.find(({ id }) => id === work)?.parentId).toBeNull()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'name-taken', categoryPath: 'Work', field: 'name' },
    ])
  })

  test('the deletion that a move waits for goes before one that would take the category along', async () => {
    // Arrange: Sub leaves the deleted Work for Projects, where the old Sub is deleted. The website refuses to delete Work.
    const fx = await startSynced([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Sub', { parentId: 2 }),
      remoteCategory(4, 'Other', { parentId: 2 }),
      remoteCategory(5, 'Projects'),
      remoteCategory(6, 'Sub', { parentId: 5 }),
      remoteCategory(7, 'Temp'),
    ])
    const ids = (await fx.file.read()).binding!.serverCategoryIds
    const localOf = (serverId: number): string =>
      Object.keys(ids).find((id) => ids[id] === serverId)!
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: localOf(6),
      destinationId: general,
    })
    await fx.command({
      type: 'categoryReparent',
      categoryId: localOf(3),
      parentId: localOf(5),
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(7, 'Other')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.categories.find(({ id }) => id === localOf(3))?.parentId).toBe(
      localOf(5),
    )
    expect(fx.dashboard.categories()).toContainEqual(
      expect.objectContaining({ id: 3, name: 'Sub', parentId: 5 }),
    )
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked', childName: 'Other' },
    ])
  })
})

describe('a new subcategory whose main category is none any more (#384)', () => {
  const books = categoryUuid(60)
  const row = categoryUuid(61)

  /** Makes "Books" inside "Work" with the note "Milk", without a connection. */
  async function startWithBooks(
    remote = [
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ],
  ) {
    const fx = await createFixture({ remote })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryCreate',
      categoryId: books,
      name: 'Books',
      color: 'green',
      parentId: work,
    })
    await fx.command({
      type: 'save',
      categoryId: books,
      baseRevision: 0,
      rows: [{ id: row, text: 'Milk' }],
    })
    return fx
  }

  /** Moves "Work" inside "General", as the website or another Mac does. */
  const moveWork = (fx: Awaited<ReturnType<typeof createFixture>>): void => {
    const { receipts } = fx.dashboard.apply([
      {
        operationId: 'elsewhere',
        type: 'reparent',
        serverId: 2,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    expect(receipts).toMatchObject([{ result: 'applied' }])
  }

  test('becomes a main category with its note, here and on the website', async () => {
    // Arrange
    const fx = await startWithBooks()
    moveWork(fx)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(localPaths(state)).toEqual({
      General: 'blue',
      'General/Work': 'blue',
      Books: 'green',
    })
    expect(dashboardPaths(fx.dashboard)).toEqual(localPaths(state))
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    const details = await fx.service.syncDetails()
    expect(details.rows).toEqual([])
    expect(details.history).toMatchObject([
      {
        kind: 'reverted',
        categoryPath: 'Books',
        field: 'parentLocalId',
        macValue: work,
      },
    ])
  })

  test('comes back into the list after the update, when an older version had lost it from there', async () => {
    // Arrange: 0.37.0 had sent it, and the website had refused it.
    const fx = await startWithBooks()
    moveWork(fx)
    await fx.file.update((state) => ({
      ...state,
      categories: state.categories.map((category) =>
        category.id === work ? { ...category, parentId: general } : category,
      ),
      binding: {
        ...state.binding!,
        base: {
          ...state.binding!.base,
          [work]: { ...state.binding!.base[work]!, parentLocalId: general },
        },
        declined: {
          [books]: {
            create: {
              kind: 'invalid-parent',
              localValue: `Books\u0000green\u0000${work}`,
              serverValue: null,
            },
          },
        },
      },
    }))

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toMatchObject({ Books: 'green' })
    expect(localPaths(await fx.file.read())).toMatchObject({ Books: 'green' })
  })

  test('asks for another name when a main category has its name already, and both notes stay apart', async () => {
    // Arrange
    const fx = await startWithBooks([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books'),
    ])
    const main = (await fx.file.read()).categories.find(
      ({ id, name }) => name === 'Books' && id !== books,
    )!.id
    await fx.command({
      type: 'save',
      categoryId: main,
      baseRevision: 0,
      rows: [{ id: categoryUuid(62), text: 'Tea' }],
    })
    moveWork(fx)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const asked = (await fx.service.syncDetails()).rows
    const waiting = await fx.file.read()
    await fx.command({
      type: 'syncDetailAction',
      rowId: `${books}:name`,
      action: 'choose-another-name',
      name: 'Novels',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(asked).toMatchObject([
      { type: 'name-taken', categoryPath: 'Books', field: 'name' },
    ])
    for (const state of [waiting, await fx.file.read()]) {
      expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
      expect(state.drafts[main]?.rows).toMatchObject([{ text: 'Tea' }])
    }
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      'General/Work': 'blue',
      Books: 'blue',
      Novels: 'green',
    })
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('leaves another category its new name, and asks about itself', async () => {
    // Arrange: Reading has got the name Books here.
    const fx = await startWithBooks([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Reading'),
    ])
    const reading = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Reading',
    )!.id
    await fx.command({
      type: 'categoryRename',
      categoryId: reading,
      name: 'Books',
    })
    moveWork(fx)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toMatchObject({ Books: 'blue' })
    const { rows } = await fx.service.syncDetails()
    expect(rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken', macValue: 'Books' },
    ])
  })

  test('is not taken for one that the website makes while the Mac asks about it', async () => {
    // Arrange: there is a new main Books too. The website makes one before the Mac can send it.
    const fx = await startWithBooks()
    const main = categoryUuid(63)
    await fx.command({
      type: 'categoryCreate',
      categoryId: main,
      name: 'Books',
      color: 'rose',
      parentId: null,
    })
    await fx.command({
      type: 'save',
      categoryId: main,
      baseRevision: 0,
      rows: [{ id: categoryUuid(62), text: 'Tea' }],
    })
    moveWork(fx)
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect(state.drafts[main]?.rows).toMatchObject([{ text: 'Tea' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('asks for another name too when the website deleted its main category', async () => {
    // Arrange: a new main category has the name Books as well.
    const fx = await startWithBooks()
    const main = categoryUuid(63)
    await fx.command({
      type: 'categoryCreate',
      categoryId: main,
      name: 'Books',
      color: 'rose',
      parentId: null,
    })
    await fx.command({
      type: 'save',
      categoryId: main,
      baseRevision: 0,
      rows: [{ id: categoryUuid(62), text: 'Tea' }],
    })
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect(state.drafts[main]?.rows).toMatchObject([{ text: 'Tea' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'name-taken', categoryPath: 'Books', field: 'name' },
    ])
  })
})

describe('a category that is deleted here and changed elsewhere (#364)', () => {
  /** Deletes "Work" into "General" without a connection, while "Home" stands beside it. */
  async function startWithDeletion() {
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'save',
      categoryId: work,
      baseRevision: 0,
      rows: [{ id: categoryUuid(61), text: 'Milk' }],
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    return fx
  }

  test('comes back with its new name, and the writing stays where it went', async () => {
    // Arrange
    const fx = await startWithDeletion()
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
      Home: 'blue',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(fx.dashboard.deletions()).toEqual([])
    expect(state.drafts[general]?.rows).toMatchObject([{ text: 'Milk' }])
    const details = await fx.service.syncDetails()
    expect(details.rows).toEqual([])
    expect(details.history).toMatchObject([
      { kind: 'reverted', categoryPath: 'Garden', field: 'delete' },
    ])
  })

  test('comes back in its new place', async () => {
    // Arrange
    const fx = await startWithDeletion()
    fx.dashboard.apply([
      {
        operationId: 'elsewhere',
        type: 'reparent',
        serverId: 2,
        parentId: 3,
        expected: { parentId: null },
      },
    ])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Home: 'blue',
      'Home/Work': 'blue',
    })
    expect(localPaths(await fx.file.read())).toEqual(
      dashboardPaths(fx.dashboard),
    )
  })

  test.for<[string, 'the answer' | 'the request']>([
    ['right before the request arrives', 'the answer'],
    ['while the request is on its way for hours', 'the request'],
  ])('comes back when it gets another name %s', async ([, lost]) => {
    // Arrange: the Mac has read the list, and sends the deletion.
    const fx = await startWithDeletion()
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    if (lost === 'the request') {
      fx.dashboard.setOffline(true)
      await sendPending(fx.service, fx.dashboard, accountId)
      fx.dashboard.setOffline(false)
    }
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
      Home: 'blue',
    })
    const state = await fx.file.read()
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
    expect(state.drafts[general]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).history).toMatchObject([
      { kind: 'reverted', categoryPath: 'Garden', field: 'delete' },
    ])
  })

  test('comes back beside a new one that has its old name', async () => {
    // Arrange
    const fx = await startWithDeletion()
    const again = categoryUuid(62)
    await fx.command({
      type: 'categoryCreate',
      categoryId: again,
      name: 'Work',
      color: 'green',
      parentId: null,
    })
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
      Home: 'blue',
      Work: 'green',
    })
    expect(localPaths(state)).toEqual(dashboardPaths(fx.dashboard))
  })

  test('asks for another name for a new one that has the name it got elsewhere', async () => {
    // Arrange
    const fx = await startWithDeletion()
    const garden = categoryUuid(62)
    await fx.command({
      type: 'categoryCreate',
      categoryId: garden,
      name: 'Garden',
      color: 'green',
      parentId: null,
    })
    await fx.command({
      type: 'save',
      categoryId: garden,
      baseRevision: 0,
      rows: [{ id: categoryUuid(63), text: 'Tea' }],
    })
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[garden]?.rows).toMatchObject([{ text: 'Tea' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'name-taken', categoryPath: 'Garden', field: 'name' },
    ])
  })

  test('does not take along what was deleted into it before', async () => {
    // Arrange: Home goes into Work, and Work into General. The website gives Work another name.
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Home'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const homeId = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Home',
    )!.id
    await fx.command({
      type: 'categoryDelete',
      categoryId: homeId,
      destinationId: work,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.deletions()).toEqual([
      { sourceId: 3, destinationId: 1 },
    ])
  })

  test('takes its subcategories along, but not one that went somewhere else here', async () => {
    // Arrange
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Books', { parentId: 2 }),
        remoteCategory(4, 'Calls', { parentId: 2 }),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const calls = (await fx.file.read()).categories.find(
      ({ name }) => name === 'Calls',
    )!.id
    await fx.command({
      type: 'categoryReparent',
      categoryId: calls,
      parentId: general,
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: general,
    })
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      'General/Calls': 'blue',
      Garden: 'blue',
      'Garden/Books': 'blue',
    })
    expect(localPaths(await fx.file.read())).toEqual(
      dashboardPaths(fx.dashboard),
    )
    expect((await fx.service.syncDetails()).history).toMatchObject([
      { kind: 'reverted', categoryPath: 'Garden', field: 'delete' },
      {
        kind: 'reverted',
        categoryPath: 'Garden / Books',
        field: 'parentLocalId',
      },
    ])
  })

  test('goes when it has only another color, or came to the top with the deletion of its main category', async () => {
    // Arrange: Work and its subcategory Books are deleted here. The website deletes Work itself, and colors Home.
    const fx = await createFixture({
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Books', { parentId: 2 }),
        remoteCategory(4, 'Home'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const { categories } = await fx.file.read()
    for (const name of ['Books', 'Home', 'Work'])
      await fx.command({
        type: 'categoryDelete',
        categoryId: categories.find((category) => category.name === name)!.id,
        destinationId: general,
      })
    fx.dashboard.webDelete(2, 1)
    fx.dashboard.webRecolor(4, 'rose')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({ General: 'blue' })
    expect(localPaths(await fx.file.read())).toEqual({ General: 'blue' })
  })
})

describe('a change that waits or comes late is not undone (#384)', () => {
  test('a new category that got another name while the answer was lost does not take over the one of another Mac', async () => {
    // Arrange: another Mac makes Books right after this one has read the list, and the answer is lost.
    const fx = await createFixture({
      local: ['General'],
      remote: [remoteCategory(1, 'General', { isDefault: true })],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const books = categoryUuid(60)
    await fx.command({
      type: 'categoryCreate',
      categoryId: books,
      name: 'Books',
      color: 'green',
      parentId: null,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Books', null, 'rose')
    for (const id of Object.keys((await fx.file.read()).categoryOutbox))
      fx.dashboard.loseResponseFor.add(id)
    await sendPending(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: books,
      name: 'Garden',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Books: 'rose',
      Garden: 'green',
    })
    expect(localPaths(await fx.file.read())).toEqual(
      dashboardPaths(fx.dashboard),
    )
  })

  test('moves into a category that cannot come to the top yet are not undone', async () => {
    // Arrange: Reading and the old Work go into the Work of General, which wants to come to the top.
    const fx = await createFixture({
      local: ['General'],
      remote: [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Work', { parentId: 1 }),
        remoteCategory(4, 'Reading'),
      ],
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const ids = (await fx.file.read()).binding!.serverCategoryIds
    const localOf = (serverId: number): string =>
      Object.keys(ids).find((id) => ids[id] === serverId)!
    const [old, next, reading] = [localOf(2), localOf(3), localOf(4)]
    await fx.command({ type: 'categoryRename', categoryId: next, name: 'Temp' })
    await fx.command({
      type: 'categoryReparent',
      categoryId: next,
      parentId: null,
    })
    for (const categoryId of [old, reading])
      await fx.command({ type: 'categoryReparent', categoryId, parentId: next })
    await fx.command({ type: 'categoryRename', categoryId: next, name: 'Work' })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    const { rows } = await fx.service.syncDetails()
    const parentOf = (id: string): string | null =>
      state.categories.find((category) => category.id === id)!.parentId
    expect([parentOf(reading), parentOf(old)]).toEqual([next, next])
    expect(rows.length > 0 || parentOf(next) === null).toBe(true)
  })
})

describe('a category never leaves the lists (#384)', () => {
  /** Syncs a Mac with this list of the website, and finds its categories by the ids of the website. */
  async function startWith(remote: EditorCategory[]) {
    const fx = await createFixture({ local: ['General'], remote })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const { serverCategoryIds } = (await fx.file.read()).binding!
    const localOf = (serverId: number): string =>
      Object.keys(serverCategoryIds).find(
        (id) => serverCategoryIds[id] === serverId,
      )!
    const add = async (
      categoryId: string,
      {
        name,
        parentId,
        text,
      }: { name: string; parentId: string | null; text: string },
    ): Promise<void> => {
      await fx.command({
        type: 'categoryCreate',
        categoryId,
        name,
        color: 'green',
        parentId,
      })
      await fx.command({
        type: 'save',
        categoryId,
        baseRevision: 0,
        rows: [{ id: randomUUID(), text }],
      })
    }
    const remove = async (serverId: number): Promise<OfflineWorkspace> =>
      fx.command({
        type: 'categoryDelete',
        categoryId: localOf(serverId),
        destinationId: general,
      })
    return { ...fx, localOf, add, remove }
  }

  /** The paths of all categories here. A missing main category shows as "?". */
  const allPaths = (state: OfflineWorkspace): string[] =>
    state.categories
      .map(({ name, parentId }) => {
        if (parentId === null) return name
        const main = state.categories.find(({ id }) => id === parentId)
        return `${main ? (main.parentId === null ? main.name : `${main.name}!`) : '?'}/${name}`
      })
      .sort()

  test('one that the website makes inside a category that is deleted here stands at the top, while the Mac asks', async () => {
    // Arrange: the website refuses the deletion, because a main Books stands there.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books'),
    ])
    await fx.remove(2)
    fx.dashboard.webCreate('Books', 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Books',
      'Books',
      'General',
    ])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked', childName: 'Books' },
    ])
  })

  test('one that the website makes inside a category that is deleted here does not take a new note of its name', async () => {
    // Arrange: Work is deleted and made again here. The website makes Work / Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ])
    await fx.remove(2)
    const added = categoryUuid(60)
    await fx.add(added, { name: 'Work', parentId: null, text: 'Milk' })
    fx.dashboard.webCreate('Work', 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[added]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${added}:name`, type: 'name-taken' },
    ])
  })

  test('one that got another name elsewhere comes back to the top when its main category stays deleted', async () => {
    // Arrange
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await fx.remove(3)
    await fx.remove(2)
    fx.dashboard.webRename(3, 'Novels')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual(['General', 'Novels'])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Novels: 'blue',
    })
  })

  test('a new one that moves up asks also when another category gets its name in the same sync', async () => {
    // Arrange: the website deletes Work, and gives Home the name Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const books = categoryUuid(60)
    await fx.add(books, {
      name: 'Books',
      parentId: fx.localOf(2),
      text: 'Milk',
    })
    fx.dashboard.webDelete(2, 1)
    fx.dashboard.webRename(3, 'Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('of two new ones that move up with the same name, one goes and the Mac asks about the other', async () => {
    // Arrange
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    for (const [id, serverId, text] of [
      [categoryUuid(60), 2, 'Milk'],
      [categoryUuid(61), 3, 'Tea'],
    ] as const)
      await fx.add(id, { name: 'Books', parentId: fx.localOf(serverId), text })
    fx.dashboard.webDelete(2, 1)
    fx.dashboard.webDelete(3, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[categoryUuid(60)]?.rows).toMatchObject([
      { text: 'Milk' },
    ])
    expect(state.drafts[categoryUuid(61)]?.rows).toMatchObject([
      { text: 'Tea' },
    ])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Books: 'green',
    })
    expect((await fx.service.syncDetails()).rows).toHaveLength(1)
  })

  test('a move that would hide a subcategory from the website is taken back, and History says so', async () => {
    // Arrange: Work waits to go into a new Home, and the website makes Books in Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const plans = categoryUuid(60)
    await fx.add(plans, { name: 'Plans', parentId: null, text: 'Milk' })
    for (const serverId of [2, 3])
      await fx.command({
        type: 'categoryReparent',
        categoryId: fx.localOf(serverId),
        parentId: plans,
      })
    await fx.command({
      type: 'categoryRename',
      categoryId: plans,
      name: 'Home',
    })
    fx.dashboard.webCreate('Books', 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'General',
      'Home',
      'Home/Home',
      'Work',
      'Work/Books',
    ])
    expect((await fx.service.syncDetails()).history).toMatchObject([
      { kind: 'reverted', categoryPath: 'Work', field: 'parentLocalId' },
    ])
  })

  test('a subcategory that was deleted here too does not come back with its main category', async () => {
    // Arrange
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    await fx.remove(3)
    await fx.remove(2)
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual(['Garden', 'General'])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
    })
  })

  test('nothing is asked about a category that the website has deleted, with its main category or without', async () => {
    // Arrange: a main Books stands there, and the website deletes Work / Books and then Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Books'),
    ])
    fx.dashboard.webDelete(3, 1)
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual(['Books', 'General'])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('two that got the same name and place on purpose become one, also when the old main category is deleted then', async () => {
    // Arrange: Books is made in Home here. The website moves its Books there, and deletes Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Home'),
    ])
    await fx.add(categoryUuid(60), {
      name: 'Books',
      parentId: fx.localOf(4),
      text: 'Milk',
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 3,
        parentId: 4,
        expected: { parentId: 2 },
      },
    ])
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(allPaths(state)).toEqual(['General', 'Home', 'Home/Books'])
    expect(JSON.stringify(state.drafts)).toContain('"Milk"')
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a question about a name is over when the category has gone somewhere else', async () => {
    // Arrange: the new Work has to ask, because the old one wants to go into it. Then both go somewhere else.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Archive'),
    ])
    const added = categoryUuid(60)
    const move = async (categoryId: string, parentId: string) =>
      fx.command({ type: 'categoryReparent', categoryId, parentId })
    await fx.add(added, { name: 'Temp', parentId: null, text: 'Milk' })
    await move(fx.localOf(2), added)
    await fx.command({
      type: 'categoryRename',
      categoryId: added,
      name: 'Work',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const asked = (await fx.service.syncDetails()).rows
    await move(fx.localOf(2), fx.localOf(3))
    await move(added, general)
    fx.dashboard.webCreate('Work', 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(asked).toMatchObject([{ id: `${added}:name` }])
    expect(allPaths(await fx.file.read())).toEqual([
      'Archive',
      'Archive/Work',
      'General',
      'General/Work',
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a move into a category that the website has just deleted is taken back without a question', async () => {
    // Arrange: a main Books stands there. Work / Books goes into Archive.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Books'),
      remoteCategory(5, 'Archive'),
    ])
    await fx.command({
      type: 'categoryReparent',
      categoryId: fx.localOf(3),
      parentId: fx.localOf(5),
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webDelete(5, 1)

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Books',
      'General',
      'Work',
      'Work/Books',
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('a move that the website refuses each time does not go up again and again', async () => {
    // Arrange: the new Home has to ask. Work still has Calls there, which waits for that answer.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Calls', { parentId: 3 }),
      remoteCategory(5, 'Work', { parentId: 1 }),
    ])
    const added = categoryUuid(60)
    const move = async (categoryId: string, parentId: string | null) =>
      fx.command({ type: 'categoryReparent', categoryId, parentId })
    const rename = async (categoryId: string, name: string) =>
      fx.command({ type: 'categoryRename', categoryId, name })
    await fx.add(added, { name: 'Temp', parentId: null, text: 'Milk' })
    await move(fx.localOf(2), added)
    await move(fx.localOf(4), added)
    await rename(added, 'Home')
    await rename(fx.localOf(3), 'Spare')
    await move(fx.localOf(5), null)
    await move(fx.localOf(3), general)
    await rename(fx.localOf(3), 'Work')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const before = fx.dashboard.requestCount()

    // Act
    for (let pass = 0; pass < 4; pass++)
      await runPass(fx.service, fx.dashboard, accountId)

    // Assert
    expect(fx.dashboard.requestCount()).toBe(before)
  })

  test('one that the website makes inside a category that comes back stays in it', async () => {
    // Arrange
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ])
    await fx.remove(2)
    fx.dashboard.webRename(2, 'Garden')
    fx.dashboard.webCreate('Books', 2)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Garden',
      'Garden/Books',
      'General',
    ])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
      'Garden/Books': 'blue',
    })
  })

  test('nothing is asked about a deleted category that still has writing here, when its main category goes too', async () => {
    // Arrange: a main Books stands there. Work / Books has a note, and the website deletes it, and Work after a sync.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Books'),
    ])
    await fx.command({
      type: 'save',
      categoryId: fx.localOf(3),
      baseRevision: 0,
      rows: [{ id: categoryUuid(61), text: 'Milk' }],
    })
    fx.dashboard.webDelete(3, 1)
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    fx.dashboard.webDelete(2, 1)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[fx.localOf(3)]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('one that moved up keeps its note when another gets its name later, before it could be sent', async () => {
    // Arrange: Books moves up, because Work went into General. The connection breaks before it is sent.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Home'),
    ])
    const books = categoryUuid(60)
    await fx.add(books, {
      name: 'Books',
      parentId: fx.localOf(2),
      text: 'Milk',
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 2,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(3, 'Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('one that moved up does not become one with a new one of another Mac that the next list shows', async () => {
    // Arrange: Books moves up, because Work went into General. The connection breaks before it is sent. Then another
    // Mac makes a main Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ])
    const books = categoryUuid(60)
    await fx.add(books, {
      name: 'Books',
      parentId: fx.localOf(2),
      text: 'Milk',
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 2,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    const theirs = fx.dashboard.webCreate('Books')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.binding?.serverCategoryIds[books]).toBeUndefined()
    expect(Object.values(state.binding!.serverCategoryIds)).toContain(theirs)
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('one that moved up does not become one with a new one of another Mac when it is sent before the next list', async () => {
    // Arrange: Books moves up, because Work went into General. The connection breaks before it is sent. Then another
    // Mac makes a main Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ])
    const books = categoryUuid(60)
    await fx.add(books, {
      name: 'Books',
      parentId: fx.localOf(2),
      text: 'Milk',
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 2,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    const theirs = fx.dashboard.webCreate('Books')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.binding?.serverCategoryIds[books]).toBeUndefined()
    expect(Object.values(state.binding!.serverCategoryIds)).toContain(theirs)
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('a move to the top that the website cannot read waits for "Try again", also when a deletion needs it', async () => {
    // Arrange: Work goes into the new Home, which stands in Books, the old subcategory of Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    const [work, books, home] = [fx.localOf(2), fx.localOf(3), categoryUuid(60)]
    await fx.command({
      type: 'categoryReparent',
      categoryId: books,
      parentId: null,
    })
    await fx.add(home, { name: 'Home', parentId: books, text: 'Milk' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: work,
      destinationId: home,
    })
    const readMoves = async (): Promise<string[]> => {
      await fx.service.reconcileCategories({
        ...fx.dashboard.bootstrap(accountId),
        displayEmail: null,
      })
      const { sendable } = await fx.service.categoryPending(16)
      return sendable
        .filter(({ operation }) => operation.type === 'reparent')
        .map(({ operation }) => operation.operationId)
    }
    const [move] = await readMoves()
    await fx.service.markCategorySent(accountId, [move!])
    await fx.service.parkCategory(accountId, [move!])

    // Act
    const moves = await readMoves()

    // Assert
    expect(moves).toEqual([])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:parentLocalId`, type: 'parked' },
    ])
  })

  test('one that moved up does not take the place of a deleted one that has just got its name elsewhere (#471)', async () => {
    // Arrange: Projects goes into the new Books, which moves up, because Work went into General. Before Books is sent,
    // another Mac gives Projects its name.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Projects'),
      remoteCategory(3, 'Work'),
    ])
    const books = categoryUuid(60)
    await fx.add(books, {
      name: 'Books',
      parentId: fx.localOf(3),
      text: 'Milk',
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: fx.localOf(2),
      destinationId: books,
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 3,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(2, 'Books')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(allPaths(state)).toEqual([
      'Books',
      'Books',
      'General',
      'General/Work',
    ])
    expect(state.binding?.serverCategoryIds[books]).toBeUndefined()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('one stays in its main category on the website while the deletion of that one waits for a new name (#471)', async () => {
    // Arrange: Work goes into the new Home. Home moves up, because Garden went into General, and meets a main Home.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Garden'),
      remoteCategory(5, 'Home'),
    ])
    const home = categoryUuid(60)
    await fx.add(home, {
      name: 'Home',
      parentId: fx.localOf(4),
      text: 'Milk',
    })
    await fx.command({
      type: 'categoryDelete',
      categoryId: fx.localOf(2),
      destinationId: home,
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 4,
        parentId: 1,
        expected: { parentId: null },
      },
    ])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${home}:name`, type: 'name-taken' },
    ])
    expect(Object.keys(dashboardPaths(fx.dashboard)).sort()).toEqual([
      'General',
      'General/Garden',
      'Home',
      'Work',
      'Work/Books',
    ])
  })

  test('a new one does not take the place of a deleted one that another Mac has just put there (#471)', async () => {
    // Arrange: Home / Books goes into a new main Books. Before that one is sent, another Mac puts the old one there.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Books', { parentId: 2 }),
    ])
    const books = categoryUuid(60)
    await fx.add(books, { name: 'Books', parentId: null, text: 'Milk' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: fx.localOf(3),
      destinationId: books,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 3,
        parentId: null,
        expected: { parentId: 2 },
      },
    ])

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(allPaths(state)).toEqual(['Books', 'Books', 'General', 'Home'])
    expect(state.binding?.serverCategoryIds[books]).toBeUndefined()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { id: `${books}:name`, type: 'name-taken' },
    ])
  })

  test('two deletions into new categories, each inside the old subcategory of the other, both go through', async () => {
    // Arrange: Work goes into the new Plans in Garden, and Home into the new Notes in Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Home'),
      remoteCategory(5, 'Garden', { parentId: 4 }),
    ])
    const [plans, notes] = [categoryUuid(60), categoryUuid(61)]
    for (const serverId of [3, 5])
      await fx.command({
        type: 'categoryReparent',
        categoryId: fx.localOf(serverId),
        parentId: null,
      })
    await fx.add(plans, {
      name: 'Plans',
      parentId: fx.localOf(5),
      text: 'Milk',
    })
    await fx.add(notes, {
      name: 'Notes',
      parentId: fx.localOf(3),
      text: 'Bread',
    })
    for (const [serverId, destinationId] of [
      [2, plans],
      [4, notes],
    ] as const)
      await fx.command({
        type: 'categoryDelete',
        categoryId: fx.localOf(serverId),
        destinationId,
      })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(Object.keys(dashboardPaths(fx.dashboard)).sort()).toEqual([
      'Books',
      'Books/Notes',
      'Garden',
      'Garden/Plans',
      'General',
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test.for<[string, 'on the website' | 'here' | 'in the file']>([
    ['when that one goes into another one on the website', 'on the website'],
    ['when that one goes into another one here', 'here'],
    ['when a file of 0.39.0 has it on a third level', 'in the file'],
  ])(
    'one that the website has deleted, with its writing, comes out of its main category %s',
    async ([, where]) => {
      // Arrange: the website has deleted Work, and its note is still here. It stands in Garden.
      const fx = await startWith([
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Garden'),
      ])
      const [general, work, garden] = [1, 2, 3].map(fx.localOf) as [
        string,
        string,
        string,
      ]
      await fx.command({
        type: 'save',
        categoryId: work,
        baseRevision: 0,
        rows: [{ id: randomUUID(), text: 'Milk' }],
      })
      await fx.command({
        type: 'categoryReparent',
        categoryId: work,
        parentId: garden,
      })
      fx.dashboard.webDelete(2, 1)
      await runUntilSettled(fx.service, fx.dashboard, accountId)
      if (where === 'here')
        await fx.command({
          type: 'categoryReparent',
          categoryId: garden,
          parentId: general,
        })
      else
        fx.dashboard.apply([
          {
            operationId: 'website',
            type: 'reparent',
            serverId: 3,
            parentId: 1,
            expected: { parentId: null },
          },
        ])
      if (where === 'in the file')
        await fx.file.update((state) => ({
          ...state,
          categories: state.categories.map((category) =>
            category.id === garden
              ? { ...category, parentId: general }
              : category,
          ),
          binding: {
            ...state.binding!,
            base: {
              ...state.binding!.base,
              [garden]: {
                ...state.binding!.base[garden]!,
                parentLocalId: general,
              },
            },
          },
        }))

      // Act
      await runUntilSettled(fx.service, fx.dashboard, accountId)

      // Assert
      const state = await fx.file.read()
      expect(allPaths(state)).toEqual(['General', 'General/Garden', 'Work'])
      expect(state.drafts[work]?.rows).toMatchObject([{ text: 'Milk' }])
      expect((await fx.service.syncDetails()).rows).toEqual([])
    },
  )

  test('one that only this Mac has deleted does not come back because of a space in its older name', async () => {
    // Arrange: the website has an older "Work ", and answers the new Work of this Mac with that one. The Mac deletes it
    // before it reads the list again.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
    ])
    const added = categoryUuid(60)
    await fx.add(added, { name: 'Work', parentId: null, text: 'Milk' })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Work ')
    await sendPending(fx.service, fx.dashboard, accountId)
    await deleteInto(fx, [added, fx.localOf(1)])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({ General: 'blue' })
    expect(allPaths(await fx.file.read())).toEqual(['General'])
  })

  test('one that only this Mac has deleted goes, also when the website refuses its main category in the same request', async () => {
    // Arrange: Books and Work, its main category, are deleted here. Notes in Work would meet a main Notes.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Notes', { parentId: 2 }),
    ])
    const [general, work, books] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    await deleteInto(fx, [work, general], [books, general])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Notes')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(Object.keys(dashboardPaths(fx.dashboard)).sort()).toEqual([
      'General',
      'Notes',
      'Work',
      'Work/Notes',
    ])
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'delete-blocked', childName: 'Notes' },
    ])
  })

  test('one takes the place of a deleted one whose older name has a space at its end', async () => {
    // Arrange: only the list of the website has the space, and its answers do not. Work goes into the new Work.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work '),
    ])
    const again = categoryUuid(60)
    const old = fx.localOf(2)
    await fx.command({
      type: 'categoryRename',
      categoryId: old,
      name: 'Jobs',
    })
    await fx.add(again, { name: 'Work', parentId: null, text: 'Milk' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: old,
      destinationId: again,
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.binding?.serverCategoryIds[again]).toBe(2)
    expect(state.categoryOutbox).toEqual({})
  })

  test('History does not say that one went back into its main category when another Mac has taken it out (#471)', async () => {
    // Arrange: Work is deleted here. Elsewhere Books goes to the top, and Work into Home.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Home'),
    ])
    await fx.remove(2)
    fx.dashboard.apply([
      {
        operationId: 'website-1',
        type: 'reparent',
        serverId: 3,
        parentId: null,
        expected: { parentId: 2 },
      },
      {
        operationId: 'website-2',
        type: 'reparent',
        serverId: 2,
        parentId: 4,
        expected: { parentId: null },
      },
    ])

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Books',
      'General',
      'Home',
      'Home/Work',
    ])
    expect((await fx.service.syncDetails()).history).toMatchObject([
      { kind: 'reverted', categoryPath: 'Home / Work', field: 'delete' },
    ])
  })

  test('one that got a subcategory here keeps it when its old main category comes back', async () => {
    // Arrange: Work is deleted, so Books stands at the top, and Reading goes into it. Elsewhere Work gets another name.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Reading'),
    ])
    await fx.remove(2)
    await fx.command({
      type: 'categoryReparent',
      categoryId: fx.localOf(4),
      parentId: fx.localOf(3),
    })
    fx.dashboard.webRename(2, 'Garden')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Books',
      'Books/Reading',
      'Garden',
      'General',
    ])
    expect(Object.keys(dashboardPaths(fx.dashboard)).sort()).toEqual([
      'Books',
      'Books/Reading',
      'Garden',
      'General',
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('one that is deleted here while its rename is on its way comes back, when another Mac has renamed it', async () => {
    // Arrange: both rename Work. This Mac deletes it before the answer comes.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
    ])
    await fx.command({
      type: 'categoryRename',
      categoryId: fx.localOf(2),
      name: 'Jobs',
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(2, 'Garden')
    const { sendable } = await fx.service.categoryPending(16)
    const sent = await fx.service.markCategorySent(
      accountId,
      sendable.map(({ operation }) => operation.operationId),
    )
    await fx.remove(2)
    await fx.service.acceptCategoryReceipts(
      accountId,
      fx.dashboard.apply(sent.map(({ wire }) => wire!)).receipts,
    )

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'blue',
    })
    expect(localPaths(await fx.file.read())).toEqual(
      dashboardPaths(fx.dashboard),
    )
  })

  test('a new one that got another name while the answer was lost does not take over an old one that got its first name', async () => {
    // Arrange: Projects goes into the new Work. Another Mac gives Projects the name Work, and the answer is lost.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Projects'),
    ])
    const added = categoryUuid(60)
    await fx.add(added, { name: 'Work', parentId: null, text: 'Milk' })
    await fx.command({
      type: 'categoryDelete',
      categoryId: fx.localOf(2),
      destinationId: added,
    })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webRename(2, 'Work')
    for (const id of Object.keys((await fx.file.read()).categoryOutbox))
      fx.dashboard.loseResponseFor.add(id)
    await sendPending(fx.service, fx.dashboard, accountId)
    await fx.command({
      type: 'categoryRename',
      categoryId: added,
      name: 'Garden',
    })

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[added]?.rows).toMatchObject([{ text: 'Milk' }])
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Garden: 'green',
      Work: 'blue',
    })
  })

  test('the answer "Use …" does not put a category where no list shows it', async () => {
    // Arrange: Team cannot come to the top, because another Mac made a Team there. Work wants to go into it.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Team', { parentId: 1 }),
      remoteCategory(3, 'Work'),
    ])
    for (const [serverId, parentId] of [
      [2, null],
      [3, fx.localOf(2)],
    ] as const)
      await fx.command({
        type: 'categoryReparent',
        categoryId: fx.localOf(serverId),
        parentId,
      })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webCreate('Team')
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Act
    const reason = refusal(
      fx.command({
        type: 'syncDetailAction',
        rowId: `${fx.localOf(3)}:parentLocalId`,
        action: 'use-mac-value',
      }),
    )

    // Assert
    expect(await reason).toMatchObject({ reason: 'invalid-parent' })
    expect(allPaths(await fx.file.read())).toEqual([
      'General',
      'General/Team',
      'Team',
      'Work',
    ])
  })

  test('nothing is asked about a removed category with writing whose main category is long gone', async () => {
    // Arrange: files that came from an older version. A main Books stands there.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Books'),
    ])
    const left = categoryUuid(60)
    await fx.file.update((state) => ({
      ...state,
      categories: [
        ...state.categories,
        {
          ...state.categories[0]!,
          id: left,
          name: 'Books',
          isDefault: false,
          parentId: categoryUuid(61),
          removed: true,
        },
      ],
      drafts: {
        ...state.drafts,
        [left]: {
          revision: 1,
          rows: [{ id: categoryUuid(62), text: 'Milk' }],
        },
      },
    }))

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.file.read()).drafts[left]?.rows).toMatchObject([
      { text: 'Milk' },
    ])
    expect((await fx.service.syncDetails()).rows).toEqual([])
  })

  test('one whose move was taken back stands at the top when its old main category is deleted here', async () => {
    // Arrange: Books goes from Work into Home, and Work is deleted. Elsewhere, Home goes into General. The website
    // cannot delete Work, because a main Books stands there.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Work'),
      remoteCategory(3, 'Books', { parentId: 2 }),
      remoteCategory(4, 'Home'),
    ])
    await fx.command({
      type: 'categoryReparent',
      categoryId: fx.localOf(3),
      parentId: fx.localOf(4),
    })
    await fx.remove(2)
    fx.dashboard.apply([
      {
        operationId: 'website',
        type: 'reparent',
        serverId: 4,
        parentId: 1,
        expected: { parentId: null },
      },
    ])
    fx.dashboard.webCreate('Books')

    // Act: the connection breaks right after the list was read.
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })

    // Assert
    expect(allPaths(await fx.file.read())).toEqual([
      'Books',
      'Books',
      'General',
      'General/Home',
    ])
  })

  /** Gives a category to a deletion here, by the id of the website or of this Mac. */
  const deleteInto = async (
    fx: Awaited<ReturnType<typeof startWith>>,
    ...pairs: [from: string, into: string][]
  ): Promise<void> => {
    for (const [categoryId, destinationId] of pairs)
      await fx.command({ type: 'categoryDelete', categoryId, destinationId })
  }

  /**
   * Names the category of the website in which the lines of an old one stand now, there and as this Mac shows it.
   * The website moves them with each deletion, in the order in which they came.
   */
  async function findLinesOf(
    fx: Awaited<ReturnType<typeof startWith>>,
    [localId, serverId]: [localId: string, serverId: number],
  ): Promise<{ website?: string; mac?: string }> {
    const state = await fx.file.read()
    const nameOf = (id: number | undefined): string | undefined =>
      fx.dashboard.categories().find((category) => category.id === id)?.name
    const place = fx.dashboard
      .deletions()
      .reduce(
        (now, { sourceId, destinationId }) =>
          now === sourceId ? destinationId : now,
        serverId,
      )
    return {
      website: nameOf(place),
      mac: nameOf(
        state.binding?.serverCategoryIds[categoryThatTookOver(state, localId)],
      ),
    }
  }

  test('older lines go through a category that was never sent, and the next one comes back (#390)', async () => {
    // Arrange: Home goes into the new Plans, Plans into Garden, and Garden into General. Elsewhere Garden is renamed.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Garden'),
    ])
    const [general, home, garden] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    const plans = categoryUuid(60)
    await fx.add(plans, { name: 'Plans', parentId: null, text: 'Milk' })
    await deleteInto(fx, [home, plans], [plans, garden], [garden, general])
    fx.dashboard.webRename(3, 'Reading')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'General',
      mac: 'General',
    })
  })

  test('older lines go through a category that another Mac has deleted, and the next one comes back (#390)', async () => {
    // Arrange: Home goes into Work, Work into Garden, and Garden into General. Elsewhere Work is gone, and Garden has
    // another name.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Garden'),
    ])
    const [general, home, work, garden] = [1, 2, 3, 4].map(fx.localOf) as [
      string,
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work], [work, garden], [garden, general])
    fx.dashboard.webDelete(3, 1)
    fx.dashboard.webRename(4, 'Reading')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'General',
      mac: 'General',
    })
  })

  test('older lines stay where their deletion brought them when the person keeps the category in between (#390)', async () => {
    // Arrange: Home goes into Work, and Work into General. The website refuses Work, because its Books would meet a
    // main Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Books', { parentId: 3 }),
    ])
    const [general, home, work] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work], [work, general])
    fx.dashboard.webCreate('Books')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const { rows } = await fx.service.syncDetails()

    // Act
    await fx.command({
      type: 'syncDetailAction',
      rowId: rows.find(({ type }) => type === 'delete-blocked')!.id,
      action: 'keep-dashboard-value',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'General',
      mac: 'General',
    })
  })

  test('older lines follow the last deletion when the sync breaks off after a category came back (#390)', async () => {
    // Arrange: Home goes into Work, and Work into Garden. Elsewhere Work is renamed. The Mac reads that, and the
    // connection breaks. Then Garden goes into General, and elsewhere Garden is renamed.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Garden'),
    ])
    const [general, home, work, garden] = [1, 2, 3, 4].map(fx.localOf) as [
      string,
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work], [work, garden])
    fx.dashboard.webRename(3, 'Jobs')
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    await deleteInto(fx, [garden, general])
    fx.dashboard.webRename(4, 'Reading')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'General',
      mac: 'General',
    })
  })

  test('older lines follow a deletion that waited while the category behind it was deleted and came back (#390)', async () => {
    // Arrange: Home goes into Work, Work into Garden, and Garden into Travel. Home and Garden wait, because their
    // subcategories would meet main categories. Work comes back, because it has another name elsewhere.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Garden'),
      remoteCategory(5, 'Travel'),
      remoteCategory(6, 'Books', { parentId: 2 }),
      remoteCategory(7, 'Notes', { parentId: 4 }),
    ])
    const [general, home, work, garden, travel] = [1, 2, 3, 4, 5].map(
      fx.localOf,
    ) as [string, string, string, string, string]
    await deleteInto(fx, [home, work], [work, garden], [garden, travel])
    const books = fx.dashboard.webCreate('Books')
    const notes = fx.dashboard.webCreate('Notes')
    fx.dashboard.webRename(3, 'Jobs')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    await deleteInto(fx, [travel, general])
    fx.dashboard.webRename(5, 'Trips')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const waiting = (await fx.service.syncDetails()).rows.map(
      ({ type }) => type,
    )

    // Act: nothing stands in their way any more.
    fx.dashboard.webRename(books, 'Novels')
    fx.dashboard.webRename(notes, 'Ideas')
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(waiting).toEqual(['delete-blocked', 'delete-blocked'])
    expect((await fx.service.syncDetails()).rows).toEqual([])
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'General',
      mac: 'General',
    })
  })

  test('older lines go where another Mac has deleted their category, when this one had not sent its own deletion yet (#390)', async () => {
    // Arrange: Home goes into Work, and Work into General. Elsewhere Work is renamed. The Mac reads that, and the
    // connection breaks. Then another Mac deletes Home into Garden.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Garden'),
    ])
    const [general, home, work] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work], [work, general])
    fx.dashboard.webRename(3, 'Jobs')
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    fx.dashboard.webDelete(2, 4)

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'Garden',
      mac: 'Garden',
    })
  })

  test('older lines stay with the new category that took the place of their own, when the one in between comes back (#390)', async () => {
    // Arrange: Home goes into Work, and Work into a new Home. Elsewhere Work is renamed.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
    ])
    const [home, work] = [2, 3].map(fx.localOf) as [string, string]
    const again = categoryUuid(60)
    await deleteInto(fx, [home, work])
    await fx.add(again, { name: 'Home', parentId: null, text: 'Milk' })
    await deleteInto(fx, [work, again])
    fx.dashboard.webRename(3, 'Jobs')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.file.read()).binding?.serverCategoryIds[again]).toBe(2)
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'Home',
      mac: 'Home',
    })
  })

  test('older lines stand in a category that comes back after the answer to their deletion got lost (#390)', async () => {
    // Arrange: Home goes into Work, and only that answer is lost. Then Work goes into General, and elsewhere Work is
    // renamed.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
    ])
    const [general, home, work] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    for (const id of Object.keys((await fx.file.read()).categoryOutbox))
      fx.dashboard.loseResponseFor.add(id)
    await sendPending(fx.service, fx.dashboard, accountId)
    await deleteInto(fx, [work, general])
    fx.dashboard.webRename(3, 'Jobs')

    // Act
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'Jobs',
      mac: 'Jobs',
    })
  })

  test('older lines stand in a category that the person keeps after the answer to their deletion got lost (#390)', async () => {
    // Arrange: Home goes into Work, and only that answer is lost. Then Work goes into General, and the website refuses
    // that, because its Books would meet a main Books.
    const fx = await startWith([
      remoteCategory(1, 'General', { isDefault: true }),
      remoteCategory(2, 'Home'),
      remoteCategory(3, 'Work'),
      remoteCategory(4, 'Books', { parentId: 3 }),
    ])
    const [general, home, work] = [1, 2, 3].map(fx.localOf) as [
      string,
      string,
      string,
    ]
    await deleteInto(fx, [home, work])
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    for (const id of Object.keys((await fx.file.read()).categoryOutbox))
      fx.dashboard.loseResponseFor.add(id)
    await sendPending(fx.service, fx.dashboard, accountId)
    await deleteInto(fx, [work, general])
    fx.dashboard.webCreate('Books')
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const { rows } = await fx.service.syncDetails()

    // Act
    await fx.command({
      type: 'syncDetailAction',
      rowId: rows.find(({ type }) => type === 'delete-blocked')!.id,
      action: 'keep-dashboard-value',
    })
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(await findLinesOf(fx, [home, 2])).toEqual({
      website: 'Work',
      mac: 'Work',
    })
  })
})

describe('another Mac changes something right before the request (#384)', () => {
  /** Syncs a Mac, lets it read the list again after the changes here, and then lets another Mac change the website. */
  async function startRace(
    remote: EditorCategory[],
    here: (fx: {
      command: Awaited<ReturnType<typeof createFixture>>['command']
      localOf: (serverId: number) => string
    }) => Promise<void>,
  ) {
    const fx = await createFixture({ local: ['General'], remote })
    await runUntilSettled(fx.service, fx.dashboard, accountId)
    const { serverCategoryIds } = (await fx.file.read()).binding!
    const localOf = (serverId: number): string =>
      Object.keys(serverCategoryIds).find(
        (id) => serverCategoryIds[id] === serverId,
      )!
    await here({ command: fx.command, localOf })
    await fx.service.reconcileCategories({
      ...fx.dashboard.bootstrap(accountId),
      displayEmail: null,
    })
    return { ...fx, localOf }
  }

  const books = categoryUuid(60)
  const makeBooks = {
    type: 'categoryCreate' as const,
    categoryId: books,
    name: 'Books',
    color: 'green' as const,
    parentId: null,
  }

  test('a new note does not go into an old category that got its name there and another place here', async () => {
    // Arrange: Work goes into Archive, and there is a new Books. The other Mac gives Work the name Books.
    const fx = await startRace(
      [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Work'),
        remoteCategory(3, 'Archive'),
      ],
      async ({ command, localOf }) => {
        await command({
          type: 'categoryReparent',
          categoryId: localOf(2),
          parentId: localOf(3),
        })
        await command(makeBooks)
        await command({
          type: 'save',
          categoryId: books,
          baseRevision: 0,
          rows: [{ id: categoryUuid(61), text: 'Milk' }],
        })
      },
    )
    fx.dashboard.webRename(2, 'Books')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    const state = await fx.file.read()
    expect(state.drafts[books]?.rows).toMatchObject([{ text: 'Milk' }])
    expect(dashboardPaths(fx.dashboard)).toMatchObject({
      'Archive/Books': 'blue',
    })
  })

  test('a new category that was deleted again here does not take the one of another Mac along', async () => {
    // Arrange: the change stands in the queue when the category is deleted.
    const fx = await startRace(
      [remoteCategory(1, 'General', { isDefault: true })],
      async ({ command }) => {
        await command(makeBooks)
      },
    )
    await fx.command({
      type: 'categoryDelete',
      categoryId: books,
      destinationId: fx.localOf(1),
    })
    fx.dashboard.webCreate('Books', null, 'rose')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect(dashboardPaths(fx.dashboard)).toEqual({
      General: 'blue',
      Books: 'rose',
    })
    expect(fx.dashboard.deletions()).toEqual([])
  })

  test('the Mac asks about a move too when its new main category cannot come to the top, because another Mac took that name', async () => {
    // Arrange
    const fx = await startRace(
      [
        remoteCategory(1, 'General', { isDefault: true }),
        remoteCategory(2, 'Team', { parentId: 1 }),
        remoteCategory(3, 'Work'),
      ],
      async ({ command, localOf }) => {
        await command({
          type: 'categoryReparent',
          categoryId: localOf(2),
          parentId: null,
        })
        await command({
          type: 'categoryReparent',
          categoryId: localOf(3),
          parentId: localOf(2),
        })
      },
    )
    fx.dashboard.webCreate('Team')

    // Act
    await sendPending(fx.service, fx.dashboard, accountId)
    await runUntilSettled(fx.service, fx.dashboard, accountId)

    // Assert
    expect((await fx.service.syncDetails()).rows).toMatchObject([
      { type: 'name-taken', field: 'parentLocalId' },
      {
        type: 'conflict',
        field: 'parentLocalId',
        macValue: 'General / Team',
        actions: ['use-mac-value', 'keep-dashboard-value'],
      },
    ])
  })
})
