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

    // Assert
    const { completions } = await fx.service.undoable({ offset: 0, limit: 10 })
    expect(
      completions.map(({ title, categoryId }) => [title, categoryId]),
    ).toEqual([['Report', general]])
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

  test('a deletion still goes where it was sent when the website gives the old one the name of the new one', async () => {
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

    // Assert
    const state = await fx.file.read()
    expect(noteOf(state, again)).toBe('Call Ada')
    expect(fx.dashboard.deletions().at(-1)).toEqual({
      sourceId: 2,
      destinationId: state.binding?.serverCategoryIds[home],
    })
    expect(Object.keys(dashboardPaths(fx.dashboard)).sort()).toEqual([
      'General',
      'Home',
      'Work',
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
