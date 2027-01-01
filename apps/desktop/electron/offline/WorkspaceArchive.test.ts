import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  WorkspaceArchiveSchema,
  type OfflineCompletion,
  type OfflineWorkspace,
  type RetiredCompletion,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, describe, expect, test } from 'vitest'

import {
  AtomicWorkspaceFile,
  type WorkspaceWriteStage,
} from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { workspaceToday } from './workspaceCounts'
import {
  ARCHIVE_MIN_AGE_MS,
  COMMAND_RECEIPT_WINDOW,
  WorkspaceService,
} from './WorkspaceService'

const directories: string[] = []
const now = Date.UTC(2026, 10, 3, 12)
const DAY = 24 * 60 * 60 * 1000

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (path) => rm(path, { recursive: true })),
  )
})

/** Builds a completion record that is settled unless the overrides say otherwise.
 * @example completion({ completedAt: now - 10 * DAY })
 */
function completion(
  overrides: Partial<OfflineCompletion> = {},
): OfflineCompletion {
  const id = overrides.id ?? randomUUID()
  const completedAt = overrides.completedAt ?? now - 10 * DAY
  return {
    id,
    categoryId: categoryUuid(1),
    originalCategoryId: categoryUuid(1),
    title: `Kept ${id.slice(0, 4)}`,
    rawText: `Kept ${id.slice(0, 4)}`,
    lineId: randomUUID(),
    lineIndex: 0,
    completedAt,
    originalCompletedAt: completedAt,
    timezone: 'Asia/Tokyo',
    revision: 1,
    undoUntil: completedAt,
    cancelled: false,
    restored: false,
    remote: null,
    clearAfter: null,
    cleared: false,
    ...overrides,
  }
}

/** Creates a device workspace plus the archive file in an isolated directory.
 * @example const fixture = await createFixture((workspace) => { ... })
 */
async function createFixture(
  seed: (workspace: OfflineWorkspace) => void,
  onStage?: (stage: WorkspaceWriteStage) => void,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-archive-'))
  directories.push(directory)
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
    onStage,
  })
  const archive = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_ARCHIVE_FILE_NAME,
    parse: WorkspaceArchiveSchema.parse,
  })
  const workspace = buildDeviceWorkspace({ categoryCount: 2 })
  seed(workspace)
  await file.initialize(workspace)
  const service = new WorkspaceService(file, () => now, randomUUID, archive)
  return { file, archive, service, directory }
}

describe('settled history leaves the keep-path snapshot', () => {
  test('a completion older than two days moves to the archive with its text intact', async () => {
    // Arrange
    const old = completion({
      title: 'Wrote the quarterly plan',
      rawText: '- [x] Wrote the quarterly plan',
    })
    const { file, archive, service } = await createFixture((workspace) => {
      workspace.completions[old.id] = old
    })

    // Act
    const moved = await service.archiveSettled()

    // Assert
    expect(moved).toBe(1)
    expect((await file.read()).completions[old.id]).toBeUndefined()
    expect((await archive.read()).completions[old.id]).toMatchObject({
      title: 'Wrote the quarterly plan',
      rawText: '- [x] Wrote the quarterly plan',
    })
  })

  test('a recent completion, one with a pending send and one awaiting its clear stay in the workspace', async () => {
    // Arrange
    const recent = completion({ completedAt: now - 3600_000 })
    const waiting = completion()
    const clearing = completion({ clearAfter: now + 1000 })
    const { file, service } = await createFixture((workspace) => {
      for (const item of [recent, waiting, clearing])
        workspace.completions[item.id] = item
      const operationId = randomUUID()
      workspace.outbox[operationId] = {
        state: 'queued',
        operation: {
          operationId,
          completionId: waiting.id,
          deviceId: workspace.deviceId,
          revision: 1,
          expectedRemoteRevision: 0,
          kind: 'create',
          categoryId: waiting.categoryId,
          title: waiting.title,
          completedAt: waiting.completedAt,
          originalCompletedAt: waiting.originalCompletedAt,
          timezone: 'Asia/Tokyo',
        },
      }
    })

    // Act
    const moved = await service.archiveSettled()

    // Assert
    expect(moved).toBe(0)
    expect(Object.keys((await file.read()).completions).sort()).toEqual(
      [recent.id, waiting.id, clearing.id].sort(),
    )
  })

  test('retired records older than two days move too, and a second pass finds nothing left', async () => {
    // Arrange
    const retiredId = randomUUID()
    const { file, archive, service } = await createFixture((workspace) => {
      workspace.retiredCompletions[retiredId] = {
        completedAt: now - 30 * DAY,
        originalCompletedAt: now - 30 * DAY,
        originalCategoryId: categoryUuid(1),
        timezone: 'Asia/Tokyo',
        cancelled: false,
        revision: 1,
        remoteRevision: 1,
        title: 'Shipped the release',
        rawText: 'Shipped the release',
      }
    })

    // Act
    const first = await service.archiveSettled()
    const second = await service.archiveSettled()

    // Assert
    expect([first, second]).toEqual([1, 0])
    expect((await file.read()).retiredCompletions).toEqual({})
    expect((await archive.read()).retiredCompletions[retiredId]?.title).toBe(
      'Shipped the release',
    )
  })

  test('a crash after the archive is durable but before the workspace drops the record loses nothing and the next pass finishes', async () => {
    // Arrange
    let crash = false
    const old = completion({ title: 'Survives the crash' })
    const { file, archive, service } = await createFixture(
      (workspace) => {
        workspace.completions[old.id] = old
      },
      (stage) => {
        if (crash && stage === 'before-write')
          throw new Error('Simulated power loss')
      },
    )
    crash = true

    // Act
    await expect(service.archiveSettled()).rejects.toThrow(
      'Simulated power loss',
    )
    crash = false

    // Assert: the record is in both files, then only in the archive.
    expect((await file.read()).completions[old.id]?.title).toBe(
      'Survives the crash',
    )
    expect((await archive.read()).completions[old.id]?.title).toBe(
      'Survives the crash',
    )
    expect(await service.archiveSettled()).toBe(1)
    expect((await file.read()).completions[old.id]).toBeUndefined()
    expect((await archive.read()).completions[old.id]?.title).toBe(
      'Survives the crash',
    )
  })

  test('the archive keeps its own recovery copy of the previous generation', async () => {
    // Arrange
    const first = completion({ title: 'First batch' })
    const second = completion({ title: 'Second batch' })
    const { file, archive, service } = await createFixture((workspace) => {
      workspace.completions[first.id] = first
    })
    await service.archiveSettled()
    await file.update((state) => ({
      ...state,
      revision: state.revision + 1,
      completions: { ...state.completions, [second.id]: second },
    }))

    // Act
    await service.archiveSettled()

    // Assert
    const recovery = new AtomicWorkspaceFile({
      directory: join(archive.path, '..'),
      ownerId: DEVICE_OWNER_ID,
      fileName: DEVICE_ARCHIVE_FILE_NAME,
      parse: WorkspaceArchiveSchema.parse,
    })
    expect(
      Object.keys((await recovery.previewRecoveryInfo()).workspace.completions),
    ).toEqual([first.id])
    expect(Object.keys((await archive.read()).completions).sort()).toEqual(
      [first.id, second.id].sort(),
    )
  })
})

describe('command receipts stay bounded', () => {
  test('receipts older than the window are dropped while the newest command still replays', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.revision = COMMAND_RECEIPT_WINDOW + 50
      for (let index = 1; index <= COMMAND_RECEIPT_WINDOW + 50; index++)
        workspace.commandReceipts[randomUUID()] = {
          digest: 'f'.repeat(64),
          revision: index,
        }
    })
    const command = {
      type: 'select' as const,
      commandId: randomUUID(),
      categoryId: categoryUuid(2),
    }

    // Act
    await service.execute(command)
    const revisionAfter = (await file.read()).revision
    const replay = await service.execute(command)

    // Assert
    const receipts = Object.values((await file.read()).commandReceipts)
    expect(receipts.length).toBeLessThanOrEqual(COMMAND_RECEIPT_WINDOW)
    expect(replay.revision).toBe(revisionAfter)
    expect(ARCHIVE_MIN_AGE_MS).toBe(2 * DAY)
  })
})

/** Builds a retired record that kept its text, as the checkpoint leaves it.
 * @example retired({ title: 'Send the invoice' })
 */
function retired(
  overrides: Partial<RetiredCompletion> = {},
): RetiredCompletion {
  const completedAt = overrides.completedAt ?? now - 10 * DAY
  return {
    completedAt,
    originalCompletedAt: completedAt,
    originalCategoryId: categoryUuid(1),
    timezone: 'Asia/Tokyo',
    cancelled: false,
    revision: 1,
    remoteRevision: 1,
    title: 'Send the invoice',
    rawText: '- [ ] Send the invoice',
    ...overrides,
  }
}

/** The text of every row in the first category's note. */
function noteText(workspace: OfflineWorkspace): string[] {
  return workspace.drafts[categoryUuid(1)]!.rows.map(({ text }) => text)
}

// Value: protects=a finished line can be put back whenever the writer wants it, exactly once and with its own text;
// fails_when=age, retiring or archiving ends Undo, or an undone line is offered again; no_claim=the real dashboard.
describe('Undo has no time limit', () => {
  const id = '00000000-0000-4000-8000-00000000c001'
  const undo = (completionId: string) => ({
    type: 'undo',
    commandId: randomUUID(),
    completionId,
  })

  test.each([
    [
      'still in the workspace',
      (workspace: OfflineWorkspace): void => {
        workspace.completions[id] = completion({
          id,
          title: 'Send the invoice',
          rawText: '- [ ] Send the invoice',
        })
      },
      false,
    ],
    [
      'retired after a sync',
      (workspace: OfflineWorkspace): void => {
        workspace.retiredCompletions[id] = retired()
      },
      false,
    ],
    [
      'moved to the archive',
      (workspace: OfflineWorkspace): void => {
        workspace.completions[id] = completion({
          id,
          title: 'Send the invoice',
          rawText: '- [ ] Send the invoice',
        })
      },
      true,
    ],
    [
      'retired and moved to the archive',
      (workspace: OfflineWorkspace): void => {
        workspace.retiredCompletions[id] = retired()
      },
      true,
    ],
  ])(
    'a completion %s goes back into the note with its own text, once',
    async (_place, seed, isArchived) => {
      // Arrange
      const { file, service } = await createFixture(seed)
      if (isArchived) expect(await service.archiveSettled()).toBe(1)

      // Act
      await service.execute(undo(id))
      await service.execute(undo(id))

      // Assert
      const workspace = await file.read()
      expect(
        noteText(workspace).filter((text) => text === '- [ ] Send the invoice'),
      ).toHaveLength(1)
      expect(workspace.completions[id]).toMatchObject({
        cancelled: true,
        restored: true,
      })
      expect(workspace.retiredCompletions[id]).toBeUndefined()
      expect(await service.undoable({ offset: 0, limit: 20 })).toEqual({
        total: 0,
        completions: [],
      })
    },
  )

  test('a retired completion whose finished row is still in the note is unchecked in place', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.retiredCompletions[id] = retired()
      workspace.drafts[categoryUuid(1)] = {
        revision: 1,
        rows: [
          { id: randomUUID(), text: 'Before' },
          {
            id: randomUUID(),
            text: '- [x] Send the invoice',
            completionId: id,
          },
          { id: randomUUID(), text: 'After' },
        ],
      }
    })

    // Act
    await service.execute(undo(id))

    // Assert
    expect(noteText(await file.read())).toEqual([
      'Before',
      '- [ ] Send the invoice',
      'After',
    ])
  })

  test('an undone completion is not offered again after it moves to the archive a second time', async () => {
    // Arrange
    const { archive, service } = await createFixture((workspace) => {
      workspace.retiredCompletions[id] = retired()
    })
    await service.archiveSettled()
    await service.execute(undo(id))

    // Act
    await service.archiveSettled()

    // Assert
    const stored = await archive.read()
    expect(stored.completions[id]).toMatchObject({ restored: true })
    expect(stored.retiredCompletions[id]).toBeUndefined()
    expect((await service.undoable({ offset: 0, limit: 20 })).total).toBe(0)
  })

  test('a completion the dashboard knows is sent there once as a cancellation', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.binding = {
        accountId: 'account-a',
        displayEmail: null,
        serverCategoryIds: { [categoryUuid(1)]: 1, [categoryUuid(2)]: 2 },
        base: {},
        declined: {},
        deletionReceipts: {},
        lastSyncedAt: null,
      }
      workspace.retiredCompletions[id] = retired({
        revision: 2,
        remoteRevision: 3,
      })
    })
    await service.archiveSettled()

    // Act
    await service.execute(undo(id))

    // Assert
    const sent = await service.markSentBatch('account-a', 16)
    expect(sent.map(({ operation }) => operation)).toMatchObject([
      { completionId: id, kind: 'cancel', revision: 4 },
    ])
    expect(Object.keys((await file.read()).outbox)).toHaveLength(1)
  })

  test("undoing a retired completion from today lowers today's number", async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.retiredCompletions[id] = retired({ completedAt: now })
      const other = completion({ completedAt: now })
      workspace.completions[other.id] = other
    })
    expect(
      workspaceToday(await file.read(), now, 'Asia/Tokyo').deviceTotal,
    ).toBe(2)

    // Act
    await service.execute(undo(id))

    // Assert
    expect(
      workspaceToday(await file.read(), now, 'Asia/Tokyo').deviceTotal,
    ).toBe(1)
  })

  test('the list is newest first across both files and leaves out what cannot be undone', async () => {
    // Arrange
    const names: Record<string, string> = {}
    const add = (title: string): string => {
      const newId = randomUUID()
      names[newId] = title
      return newId
    }
    const { service } = await createFixture((workspace) => {
      const live = add('Live, today')
      workspace.completions[live] = completion({ id: live, completedAt: now })
      const old = add('Archived, 9 days old')
      workspace.completions[old] = completion({
        id: old,
        title: 'Archived report',
        completedAt: now - 9 * DAY,
      })
      workspace.retiredCompletions[add('Retired, 1 day old')] = retired({
        completedAt: now - DAY,
      })
      workspace.retiredCompletions[add('Archived and retired, 30 days old')] =
        retired({
          title: 'Read the archived mail',
          completedAt: now - 30 * DAY,
        })
      const undone = add('Undone')
      workspace.completions[undone] = completion({
        id: undone,
        cancelled: true,
        restored: true,
      })
      workspace.retiredCompletions[add('Canceled on the dashboard')] = retired({
        cancelled: true,
      })
      workspace.retiredCompletions[add('Without its text')] = retired({
        title: undefined,
        rawText: undefined,
      })
    })
    await service.archiveSettled()

    // Act
    const first = await service.undoable({ offset: 0, limit: 3 })
    const second = await service.undoable({ offset: 3, limit: 3 })

    // Assert
    expect(first.total).toBe(4)
    expect(
      [...first.completions, ...second.completions].map(
        (entry) => names[entry.id],
      ),
    ).toEqual([
      'Live, today',
      'Retired, 1 day old',
      'Archived, 9 days old',
      'Archived and retired, 30 days old',
    ])

    // Act
    const found = await service.undoable({
      offset: 0,
      limit: 1,
      search: ' ARCHIVED ',
    })

    // Assert: in any case, in the workspace and in the archive, and counted beyond the page.
    expect(found.total).toBe(2)
    expect(found.completions.map((entry) => names[entry.id])).toEqual([
      'Archived, 9 days old',
    ])
  })

  // Value: protects=finding all lines of a category; fails_when=the search looks at the words of a line only, or at the category that it had before a move; no_claim=the field, see NativeEditor.first-line.test.tsx.
  test('the search also finds the lines of a category by its name, where they are now', async () => {
    // Arrange
    const [invoice, lamps] = [
      completion({ title: 'Send the invoice', completedAt: now }),
      completion({ title: 'Order lamps', completedAt: now - DAY }),
    ]
    const { service } = await createFixture((workspace) => {
      workspace.categories[1]!.name = 'Kitchen'
      workspace.completions[invoice.id] = invoice
      workspace.completions[lamps.id] = lamps
    })
    await service.execute({
      type: 'moveCompletion',
      commandId: randomUUID(),
      completionId: lamps.id,
      categoryId: categoryUuid(2),
    })

    // Act
    const found = await service.undoable({
      offset: 0,
      limit: 20,
      search: 'kitch',
    })

    // Assert
    expect(found.completions.map(({ title }) => title)).toEqual(['Order lamps'])
  })

  // Value: protects=what LiveEditor says about the finished line with the caret; fails_when=an old line has no time, one that is open again still has one, or a moved line is told in its first category; no_claim=the words below the note.
  test('a finished line tells its time and its category, also from the archive, until it is open again', async () => {
    // Arrange
    const today = completion({ completedAt: now })
    const old = completion({ completedAt: now - 30 * DAY })
    const { service } = await createFixture((workspace) => {
      workspace.completions[today.id] = today
      workspace.completions[old.id] = old
    })
    expect(await service.archiveSettled()).toBe(1)
    await service.execute({
      type: 'moveCompletion',
      commandId: randomUUID(),
      completionId: today.id,
      categoryId: categoryUuid(2),
    })

    // Act / Assert
    expect(await service.finishedLine(today.id)).toEqual({
      completedAt: now,
    })
    expect(await service.finishedLine(old.id)).toEqual({
      completedAt: now - 30 * DAY,
    })
    await service.execute(undo(old.id))
    expect(await service.finishedLine(old.id)).toBeNull()
    expect(await service.finishedLine(randomUUID())).toBeNull()
  })

  test('an archive that cannot be read leaves the completions of the workspace in the list', async () => {
    // Arrange
    const live = completion({ completedAt: now })
    const old = completion()
    const { service, directory, file } = await createFixture((workspace) => {
      workspace.completions[live.id] = live
      workspace.completions[old.id] = old
    })
    await service.archiveSettled()
    for (const name of await readdir(directory))
      if (name.startsWith(DEVICE_ARCHIVE_FILE_NAME))
        await writeFile(join(directory, name), 'not a workspace')
    const reopened = new WorkspaceService(
      file,
      () => now,
      randomUUID,
      new AtomicWorkspaceFile({
        directory,
        ownerId: DEVICE_OWNER_ID,
        fileName: DEVICE_ARCHIVE_FILE_NAME,
        parse: WorkspaceArchiveSchema.parse,
      }),
    )

    // Act
    const list = await reopened.undoable({ offset: 0, limit: 20 })

    // Assert
    expect(list.completions.map((entry) => entry.id)).toEqual([live.id])
    await expect(reopened.execute(undo(old.id))).rejects.toThrow()
    expect(noteText(await file.read())).not.toContain(old.rawText)
  })

  test('an Undo that was saved before is answered again although the archive cannot be read any more', async () => {
    // Arrange — undone, archived once more, then the archive breaks.
    const { service, directory, file } = await createFixture((workspace) => {
      workspace.retiredCompletions[id] = retired()
    })
    const command = undo(id)
    await service.execute(command)
    await service.archiveSettled()
    for (const name of await readdir(directory))
      if (name.startsWith(DEVICE_ARCHIVE_FILE_NAME))
        await writeFile(join(directory, name), 'not a workspace')
    const before = await file.read()

    // Act
    const answer = await new WorkspaceService(
      file,
      () => now,
      randomUUID,
      new AtomicWorkspaceFile({
        directory,
        ownerId: DEVICE_OWNER_ID,
        fileName: DEVICE_ARCHIVE_FILE_NAME,
        parse: WorkspaceArchiveSchema.parse,
      }),
    ).execute(command)

    // Assert
    expect(answer.revision).toBe(before.revision)
    expect(await file.read()).toEqual(before)
  })

  test('an Undo that could not be saved keeps the archived completion among the waiting updates', async () => {
    // Arrange
    let isBroken = false
    const { service } = await createFixture(
      (workspace) => {
        workspace.completions[id] = completion({ id })
      },
      (stage) => {
        if (isBroken && stage === 'before-write') throw new Error('Disk full')
      },
    )
    await service.archiveSettled()
    expect(await service.pendingTotal()).toBe(1)
    isBroken = true

    // Act
    const failed = service.execute(undo(id))

    // Assert
    await expect(failed).rejects.toThrow('Disk full')
    expect(await service.pendingTotal()).toBe(1)
    isBroken = false
    await service.execute(undo(id))
    expect(await service.pendingTotal()).toBe(0)
  })

  test('a completion that is not on this Mac is refused', async () => {
    // Arrange
    const { service } = await createFixture(() => undefined)

    // Act / Assert
    await expect(service.execute(undo(id))).rejects.toMatchObject({
      reason: 'record-unavailable',
    })
  })
})

// Value: protects=a finished task in the wrong category can be corrected at any age; fails_when=the record, its line or its
// upload ends up in two places or is lost; no_claim=the real dashboard.
describe('A finished task can move to another category', () => {
  const id = '00000000-0000-4000-8000-00000000c002'
  const move = (categoryId: string) => ({
    type: 'moveCompletion',
    commandId: randomUUID(),
    completionId: id,
    categoryId,
  })
  const undo = () => ({
    type: 'undo',
    commandId: randomUUID(),
    completionId: id,
  })
  const connect = (workspace: OfflineWorkspace): void => {
    workspace.binding = {
      accountId: 'account-a',
      displayEmail: null,
      serverCategoryIds: { [categoryUuid(1)]: 1, [categoryUuid(2)]: 2 },
      base: {},
      declined: {},
      deletionReceipts: {},
      lastSyncedAt: null,
    }
  }

  test('one that was never sent is created in the new category, with its title and time', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.completions[id] = completion({ id, title: 'Send the invoice' })
    })
    const before = (await file.read()).completions[id]!

    // Act
    await service.execute(move(categoryUuid(2)))

    // Assert — nothing but the category and the revision changed.
    const moved = (await file.read()).completions[id]!
    expect(moved).toMatchObject({
      title: 'Send the invoice',
      completedAt: Date.UTC(2026, 9, 24, 12),
      timezone: 'Asia/Tokyo',
      categoryId: categoryUuid(2),
      revision: 2,
    })
    expect(moved).toEqual({
      ...before,
      categoryId: moved.categoryId,
      revision: moved.revision,
    })
    const sent = await service.markSentBatch('account-a', 16)
    expect(sent.map(({ operation }) => operation)).toMatchObject([
      { completionId: id, kind: 'create', categoryId: categoryUuid(2) },
    ])
  })

  test.each([
    { place: 'retired after a sync', isArchived: false },
    { place: 'retired and moved to the archive', isArchived: true },
  ])('one $place is sent once, as a move', async ({ isArchived }) => {
    // Arrange
    const { service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired({ remoteRevision: 3 })
    })
    if (isArchived) expect(await service.archiveSettled()).toBe(1)

    // Act
    await service.execute(move(categoryUuid(2)))
    await service.execute(move(categoryUuid(2)))

    // Assert
    const sent = await service.markSentBatch('account-a', 16)
    expect(sent.map(({ operation }) => operation)).toMatchObject([
      {
        completionId: id,
        kind: 'relocate',
        categoryId: categoryUuid(2),
        revision: 4,
        title: 'Send the invoice',
      },
    ])
    expect(
      (await service.undoable({ offset: 0, limit: 20 })).completions,
    ).toMatchObject([{ id, categoryId: categoryUuid(2) }])
  })

  test('the category it already has changes nothing and sends nothing', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
    })

    // Act
    await service.execute(move(categoryUuid(1)))

    // Assert
    expect((await file.read()).completions[id]).toMatchObject({
      categoryId: categoryUuid(1),
      revision: 1,
    })
    expect(await service.markSentBatch('account-a', 16)).toEqual([])
  })

  test('Undo after a move puts the text into the note of the new category', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(2)))

    // Act
    await service.execute(undo())

    // Assert
    const { drafts } = await file.read()
    expect(drafts[categoryUuid(2)]!.rows.map(({ text }) => text)).toContain(
      '- [ ] Send the invoice',
    )
    expect(drafts[categoryUuid(1)]!.rows.map(({ text }) => text)).not.toContain(
      '- [ ] Send the invoice',
    )
  })

  test.each([
    { what: 'Undo unchecks', after: ['Before', '- [ ] Send the invoice'] },
    { what: 'Clear removes', after: ['Before'] },
  ])(
    '$what a finished line that stayed in the old note',
    async ({ what, after }) => {
      // Arrange
      const { file, service } = await createFixture((workspace) => {
        const lineId = randomUUID()
        workspace.completions[id] = completion({
          id,
          title: 'Send the invoice',
          rawText: '- [ ] Send the invoice',
          lineId,
          cleared: false,
        })
        workspace.drafts[categoryUuid(1)] = {
          revision: 1,
          rows: [
            { id: randomUUID(), text: 'Before' },
            { id: lineId, text: '- [x] Send the invoice', completionId: id },
          ],
        }
      })
      const elsewhere = (await file.read()).drafts[categoryUuid(2)]
      await service.execute(move(categoryUuid(2)))

      // Act
      await service.execute(
        what === 'Undo unchecks'
          ? undo()
          : { type: 'clear', commandId: randomUUID(), completionId: id },
      )

      // Assert
      const workspace = await file.read()
      expect(noteText(workspace)).toEqual(after)
      expect(workspace.drafts[categoryUuid(2)]).toEqual(elsewhere)
    },
  )

  test('clearing the visible line of a moved task keeps the room of a note that is longer than usual', async () => {
    // Arrange — a note from before the limit, without a stored allowance.
    const { file, service } = await createFixture((workspace) => {
      const lineId = randomUUID()
      workspace.completions[id] = completion({
        id,
        title: 'Send the invoice',
        rawText: 'Send the invoice',
        lineId,
        cleared: false,
      })
      workspace.drafts[categoryUuid(1)] = {
        revision: 1,
        rows: [
          { id: randomUUID(), text: 'x'.repeat(60_000) },
          { id: lineId, text: '- [x] Send the invoice', completionId: id },
        ],
      }
    })
    await service.execute(move(categoryUuid(2)))

    // Act
    await service.execute({
      type: 'clear',
      commandId: randomUUID(),
      completionId: id,
    })

    // Assert — 60,000 characters, a line break and the finished line.
    const note = (await file.read()).drafts[categoryUuid(1)]!
    expect(note.rows).toHaveLength(1)
    expect(note.inputLimit).toBe(60_023)
  })

  /** Answers a sent change the way the server does.
   * @param status - Whether the server took it.
   * @param copy - The server's copy of the task.
   */
  const answer = async (
    service: WorkspaceService,
    status: 'applied' | 'rejected',
    copy: {
      revision: number
      categoryId: number
      title?: string
      completedAt?: number
    },
  ): Promise<OfflineWorkspace> => {
    const [sent] = await service.markSentBatch('account-a', 16)
    return service.acceptReceipts('account-a', [
      {
        kind: 'completion',
        operationId: sent!.operation.operationId,
        completionId: id,
        revision: sent!.operation.revision,
        status,
        projection: {
          completionId: id,
          cancelled: false,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
          ...copy,
        },
        ...(status === 'rejected' ? { reason: 'conflict' as const } : {}),
      },
    ])
  }

  // Value: protects=the new category of a moved task after it is settled; fails_when=a sync shows and restores it in the old one; no_claim=the server, whose answers are written by hand here.
  test('after the next sync a moved task still has its new category, and can move back', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(2)))
    const synced = await answer(service, 'applied', {
      revision: 2,
      categoryId: 2,
    })

    // Act
    await service.checkpoint('account-a', synced.revision, {
      day: '2026-11-03',
      timezone: 'UTC',
      total: 1,
      fetchedAt: now,
      identities: {
        [id]: {
          completionId: id,
          revision: 2,
          cancelled: false,
          categoryId: 2,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      },
    })

    // Assert
    expect((await file.read()).completions).toEqual({})
    expect(
      (await service.undoable({ offset: 0, limit: 20 })).completions,
    ).toMatchObject([{ id, categoryId: categoryUuid(2) }])

    // Act
    await service.execute(move(categoryUuid(1)))

    // Assert
    const sent = await service.markSentBatch('account-a', 16)
    expect(sent.map(({ operation }) => operation)).toMatchObject([
      { kind: 'relocate', categoryId: categoryUuid(1), revision: 3 },
    ])
  })

  /** Deletes "Work" into "General" on this Mac. */
  const deleteWork = () => ({
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: categoryUuid(2),
    destinationId: categoryUuid(1),
  })

  // Value: protects=the category of an old task whose category was deleted; fails_when=Details shows a removed category and an id, or Undo has no note to write to; no_claim=the server, whose answers are written by hand here.
  test.each([
    { place: 'was synced', isSynced: true },
    { place: 'was never sent', isSynced: false },
  ])(
    'an old task of a deleted category that $place belongs to the category that took over',
    async ({ isSynced }) => {
      // Arrange
      const { file, service } = await createFixture((workspace) => {
        connect(workspace)
        if (isSynced)
          workspace.retiredCompletions[id] = retired({
            originalCategoryId: categoryUuid(2),
          })
        else
          workspace.completions[id] = completion({
            id,
            categoryId: categoryUuid(2),
            originalCategoryId: categoryUuid(2),
          })
      })
      expect(await service.archiveSettled()).toBe(1)
      await service.execute(deleteWork())

      // Act
      const listed = await service.undoable({ offset: 0, limit: 20 })
      await service.execute(move(categoryUuid(1)))

      // Assert
      expect(listed.completions).toMatchObject([
        { id, categoryId: categoryUuid(1) },
      ])
      expect((await file.read()).completions[id]!.categoryId).toBe(
        categoryUuid(1),
      )
      const sent = await service.markSentBatch('account-a', 16)
      expect(
        sent.map(({ operation }) => [operation.kind, operation.categoryId]),
        // The deletion still waits, and "Work" can come back. So the choice is sent, and the task stays in "General".
      ).toEqual([[isSynced ? 'relocate' : 'create', categoryUuid(1)]])
    },
  )

  /** Adds the category "Garden", which the server knows as 3. */
  const addGarden = (workspace: OfflineWorkspace): void => {
    workspace.categories.push({
      ...workspace.categories[0]!,
      id: categoryUuid(3),
      name: 'Garden',
      isDefault: false,
    })
    workspace.drafts[categoryUuid(3)] = {
      revision: 0,
      rows: [{ id: randomUUID(), text: '' }],
    }
    workspace.binding!.serverCategoryIds[categoryUuid(3)] = 3
  }

  // Value: protects=a move that only a deletion stands against; fails_when=the writer is asked about a conflict that nobody made; no_claim=the server, whose answers are written by hand here.
  test.each([
    { place: 'on this Mac', receipts: null },
    {
      place: 'on the Dashboard while its note has writing',
      receipts: { [categoryUuid(2)]: categoryUuid(1) },
    },
    {
      place: 'on the Dashboard, and later the one that took over too',
      receipts: {
        [categoryUuid(2)]: categoryUuid(4),
        [categoryUuid(4)]: categoryUuid(1),
      },
    },
  ])(
    'a move that the server refuses only because the category was deleted $place is sent again',
    async ({ receipts }) => {
      // Arrange — the server moved the task to "General" itself, which raised its revision.
      const { file, service } = await createFixture((workspace) => {
        connect(workspace)
        addGarden(workspace)
        workspace.retiredCompletions[id] = retired({
          originalCategoryId: categoryUuid(2),
        })
        if (!receipts) return
        workspace.categories.find(
          (category) => category.id === categoryUuid(2),
        )!.removed = true
        delete workspace.binding!.serverCategoryIds[categoryUuid(2)]
        workspace.binding!.deletionReceipts = receipts
      })
      if (!receipts) await service.execute(deleteWork())
      await service.execute(move(categoryUuid(3)))

      // Act
      await answer(service, 'rejected', { revision: 2, categoryId: 1 })

      // Assert
      const sent = await service.markSentBatch('account-a', 16)
      expect(sent.map(({ operation }) => operation)).toMatchObject([
        {
          kind: 'relocate',
          categoryId: categoryUuid(3),
          revision: 3,
          expectedRemoteRevision: 2,
        },
      ])
      expect(Object.keys((await file.read()).outbox)).toHaveLength(1)
    },
  )

  // Value: protects=a corrected time after the Dashboard deleted the category; fails_when=the task stays in the removed category, which takes no uploads, and nothing says so; no_claim=the server, whose answers are written by hand here.
  test('a corrected time reaches the category that took over while the removed note still has writing', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.completions[id] = completion({
        id,
        title: 'Send the invoice',
        categoryId: categoryUuid(2),
        cleared: true,
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: categoryUuid(2),
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      })
    })
    await service.execute({
      type: 'correctTime',
      commandId: randomUUID(),
      completionId: id,
      completedAt: now - 9 * DAY,
    })
    const [first] = await service.markSentBatch('account-a', 16)
    await file.update((workspace) => {
      const next = structuredClone(workspace)
      next.categories.find(
        (category) => category.id === categoryUuid(2),
      )!.removed = true
      delete next.binding!.serverCategoryIds[categoryUuid(2)]
      next.binding!.deletionReceipts = { [categoryUuid(2)]: categoryUuid(1) }
      return next
    })

    // Act
    await service.acceptReceipts('account-a', [
      {
        kind: 'completion',
        operationId: first!.operation.operationId,
        completionId: id,
        revision: first!.operation.revision,
        status: 'rejected',
        reason: 'conflict',
        projection: {
          completionId: id,
          revision: 2,
          cancelled: false,
          categoryId: 1,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      },
    ])

    // Assert
    const again = await service.markSentBatch('account-a', 16)
    expect(again.map(({ operation }) => operation)).toMatchObject([
      {
        categoryId: '00000000-0000-4000-8000-000000000001',
        completedAt: now - 9 * DAY,
        expectedRemoteRevision: 2,
      },
    ])
  })

  // Value: protects=a change that somebody else made; fails_when=the move overwrites it without a question; no_claim=the server, whose answers are written by hand here.
  test.each([
    { change: 'another title', copy: { categoryId: 1, title: 'Paid' } },
    { change: 'another time', copy: { categoryId: 1, completedAt: now } },
    { change: 'another category', copy: { categoryId: 2 } },
  ])(
    'a move that meets $change on the Dashboard still asks the writer',
    async ({ copy }) => {
      // Arrange
      const { file, service } = await createFixture((workspace) => {
        connect(workspace)
        addGarden(workspace)
        workspace.retiredCompletions[id] = retired()
      })
      await service.execute(move(categoryUuid(3)))

      // Act
      await answer(service, 'rejected', { revision: 2, ...copy })

      // Assert
      expect(Object.values((await file.read()).outbox)).toMatchObject([
        { state: 'blocked', failure: 'conflict' },
      ])
      expect(await service.markSentBatch('account-a', 16)).toEqual([])
    },
  )

  // Value: protects=the question when two Macs delete a category into different ones; fails_when=the move that goes with this deletion passes for refused by the other deletion only, and replaces it unseen; no_claim=the server, whose answers are written by hand here.
  test.each([
    { way: 'that stands in it', known: categoryUuid(2) },
    {
      way: 'that an earlier deletion has brought there',
      known: categoryUuid(4),
    },
  ])(
    'a task $way is asked about when two Macs have deleted the category into different ones',
    async ({ known }) => {
      // Arrange — "Work" goes into "General" here. Another Mac has deleted it into "Garden" before.
      const { file, service } = await createFixture((workspace) => {
        connect(workspace)
        addGarden(workspace)
        // "Home" went into "Work" before, and the Dashboard knows that.
        workspace.categoryMoves = { [categoryUuid(4)]: categoryUuid(2) }
        workspace.binding!.deletionReceipts = {
          [categoryUuid(4)]: categoryUuid(2),
        }
        workspace.completions[id] = completion({
          id,
          title: 'Send the invoice',
          categoryId: categoryUuid(2),
          remote: {
            completionId: id,
            revision: 1,
            cancelled: false,
            categoryId: known,
            title: 'Send the invoice',
            completedAt: now - 10 * DAY,
          },
        })
      })
      await service.execute(deleteWork())
      await service.reconcileCategories({
        accountId: 'account-a',
        displayEmail: null,
        categories: [
          { id: 1, name: 'General', isDefault: true },
          { id: 3, name: 'Garden', isDefault: false },
        ].map((category) => ({
          ...category,
          color: 'blue' as const,
          parentId: null,
          removed: false,
        })),
        deletions: [{ sourceId: 2, destinationId: 3 }],
      })
      const [moved] = await service.markSentBatch('account-a', 16)

      // Act
      await service.acceptReceipts('account-a', [
        {
          kind: 'completion',
          operationId: moved!.operation.operationId,
          completionId: id,
          revision: moved!.operation.revision,
          status: 'rejected',
          reason: 'conflict',
          projection: {
            completionId: id,
            revision: 2,
            cancelled: false,
            categoryId: 3,
            title: 'Send the invoice',
            completedAt: now - 10 * DAY,
          },
        },
      ])

      // Assert
      expect(await service.markSentBatch('account-a', 16)).toEqual([])
      expect(Object.values((await file.read()).outbox)).toMatchObject([
        { state: 'blocked', failure: 'conflict' },
      ])
    },
  )

  // Value: protects=the category that somebody chooses for an older task, two deletions later; fails_when=the Dashboard seems to have it there already; no_claim=the server, whose answers are written by hand here.
  test('a task goes for good where somebody puts it, also when its first category is gone and the next one waits', async () => {
    // Arrange — "Home" went into "Work" on the Dashboard too. "Work" goes into "General" only here so far.
    const home = categoryUuid(4)
    const { service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.categoryMoves = { [home]: categoryUuid(2) }
      workspace.binding!.deletionReceipts = { [home]: categoryUuid(2) }
      workspace.retiredCompletions[id] = retired({
        originalCategoryId: home,
        categoryId: home,
      })
    })
    await service.execute(deleteWork())

    // Act
    await service.execute(move(categoryUuid(1)))

    // Assert
    expect(await service.markSentBatch('account-a', 16)).toMatchObject([
      {
        operation: { kind: 'relocate', completionId: id },
        wire: { categoryId: 1 },
      },
    ])
  })

  // Value: protects=the category that somebody chooses for an older task; fails_when=the choice counts as made already, because the task stands there only until the deletion of its category is through; no_claim=the server, whose answers are written by hand here.
  test('a task that stands in a category only because its own one is deleted goes there for good when somebody chooses it', async () => {
    // Arrange — "Work" goes into "General" here, and the Dashboard does not know that yet.
    const { service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired({
        originalCategoryId: categoryUuid(2),
        categoryId: categoryUuid(2),
      })
    })
    await service.execute({
      type: 'categoryDelete',
      commandId: randomUUID(),
      categoryId: categoryUuid(2),
      destinationId: categoryUuid(1),
    })

    // Act
    await service.execute(move(categoryUuid(1)))

    // Assert
    const sent = await service.markSentBatch('account-a', 16)
    expect(sent).toMatchObject([
      {
        operation: { kind: 'relocate', completionId: id },
        wire: { categoryId: 1 },
      },
    ])
  })

  describe('a question about a finished line shows two versions that differ (#477)', () => {
    /** What the Dashboard has after a deletion of "Garden" and its Undo: nothing else than the Mac wants, three changes later. */
    const SAME = { revision: 4, categoryId: 3 }

    /** An older task that somebody has moved to "Garden" on this Mac. */
    const startWithMove = async () => {
      const fx = await createFixture((workspace) => {
        connect(workspace)
        addGarden(workspace)
        workspace.retiredCompletions[id] = retired()
      })
      await fx.service.execute(move(categoryUuid(3)))
      return fx
    }

    /** Today's number with this copy of the Dashboard, as each sync brings it at its end. */
    const look = async (
      { service, file }: Awaited<ReturnType<typeof startWithMove>>,
      copy: Partial<Parameters<typeof answer>[2]> = {},
    ): Promise<OfflineWorkspace> =>
      service.checkpoint('account-a', (await file.read()).revision, {
        day: '2026-11-03',
        timezone: 'UTC',
        total: 1,
        fetchedAt: now,
        identities: {
          [id]: {
            completionId: id,
            cancelled: false,
            title: 'Send the invoice',
            completedAt: now - 10 * DAY,
            ...SAME,
            ...copy,
          },
        },
      })

    // Value: protects=a person from a question that has no answer; fails_when=the Mac asks although both sides have the same; no_claim=the server, whose answers are written by hand here.
    test('a refused move asks nothing when the Dashboard has the task there already', async () => {
      // Arrange
      const fx = await startWithMove()

      // Act
      await answer(fx.service, 'rejected', SAME)

      // Assert
      const state = await fx.file.read()
      expect(state.outbox).toEqual({})
      expect(state.completions[id]).toMatchObject({
        categoryId: categoryUuid(3),
        revision: 4,
        remote: { revision: 4, categoryId: categoryUuid(3) },
      })
      expect(await fx.service.markSentBatch('account-a', 16)).toEqual([])
    })

    // Value: protects=the next change of such a task; fails_when=it goes up with an old number and is refused again; no_claim=the server, whose answers are written by hand here.
    test('the next change goes up on top of what the Dashboard has', async () => {
      // Arrange
      const fx = await startWithMove()
      await answer(fx.service, 'rejected', SAME)

      // Act
      await fx.service.execute(move(categoryUuid(1)))

      // Assert
      expect(await fx.service.markSentBatch('account-a', 16)).toMatchObject([
        {
          operation: {
            kind: 'relocate',
            revision: 5,
            expectedRemoteRevision: 4,
          },
        },
      ])
    })

    // Value: protects=a choice that somebody has made elsewhere; fails_when=two versions that differ in one thing pass for the same; no_claim=the server, whose answers are written by hand here.
    test.each([
      { thing: 'words', copy: { ...SAME, title: 'Paid' } },
      { thing: 'time', copy: { ...SAME, completedAt: now - 9 * DAY } },
      { thing: 'category', copy: { ...SAME, categoryId: 2 } },
      {
        thing: 'category, which is new to this Mac',
        copy: { ...SAME, categoryId: 9 },
      },
    ])(
      'two versions that differ only in their $thing are still asked about',
      async ({ copy }) => {
        // Arrange
        const fx = await startWithMove()

        // Act
        await answer(fx.service, 'rejected', copy)
        await look(fx, copy)

        // Assert
        expect(Object.values((await fx.file.read()).outbox)).toMatchObject([
          { state: 'blocked', failure: 'conflict' },
        ])
      },
    )

    // Value: protects=a change that somebody makes while the refused one is under way; fails_when=it is compared with what was sent, and is lost; no_claim=the server, whose answers are written by hand here.
    test('a change made after the request had gone is still asked about', async () => {
      // Arrange
      const fx = await startWithMove()
      const [sent] = await fx.service.markSentBatch('account-a', 16)
      await fx.service.execute(move(categoryUuid(1)))

      // Act: the Dashboard has what was sent, and not what the Mac has now.
      await fx.service.acceptReceipts('account-a', [
        {
          kind: 'completion',
          operationId: sent!.operation.operationId,
          completionId: id,
          revision: 2,
          status: 'rejected',
          reason: 'conflict',
          projection: {
            completionId: id,
            cancelled: false,
            title: 'Send the invoice',
            completedAt: now - 10 * DAY,
            ...SAME,
          },
        },
      ])

      // Assert
      const state = await fx.file.read()
      expect(state.completions[id]!.categoryId).toBe(categoryUuid(1))
      expect(Object.values(state.outbox)).toMatchObject([
        { state: 'blocked', failure: 'conflict' },
      ])
    })

    // Value: protects=people whose file has such a question from 0.40.0; fails_when=it stays until they answer it; no_claim=the server, whose answers are written by hand here.
    test.each([
      { name: 'goes away', copy: {}, left: 0 },
      { name: 'stays when the two differ', copy: { categoryId: 2 }, left: 1 },
    ])(
      'a question that is in the file already $name with the next sync',
      async ({ copy, left }) => {
        // Arrange: 0.40.0 has asked, and the file has both versions.
        const fx = await startWithMove()
        const [sent] = await fx.service.markSentBatch('account-a', 16)
        const projection = {
          completionId: id,
          revision: 4,
          cancelled: false,
          categoryId: categoryUuid(3),
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        }
        await fx.file.update((state) => ({
          ...state,
          completions: {
            ...state.completions,
            [id]: { ...state.completions[id]!, remote: projection },
          },
          outbox: {
            [sent!.operation.operationId]: {
              ...sent!,
              state: 'blocked',
              failure: 'conflict',
              receipt: {
                kind: 'completion',
                operationId: sent!.operation.operationId,
                completionId: id,
                revision: 2,
                status: 'rejected',
                reason: 'conflict',
                projection,
              },
            },
          },
        }))

        // Act
        await look(fx, copy)

        // Assert
        expect(Object.keys((await fx.file.read()).outbox)).toHaveLength(left)
      },
    )
  })

  // Value: protects=the question about a conflict; fails_when=a newer edit is sent over the refused one; no_claim=the server, whose answers are written by hand here.
  test('a second move made while the first is under way does not skip the question about a conflict', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      addGarden(workspace)
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(3)))
    const [first] = await service.markSentBatch('account-a', 16)
    await service.execute(move(categoryUuid(2)))

    // Act — another Mac gave the task a new title meanwhile.
    await service.acceptReceipts('account-a', [
      {
        kind: 'completion',
        operationId: first!.operation.operationId,
        completionId: id,
        revision: 2,
        status: 'rejected',
        reason: 'conflict',
        projection: {
          completionId: id,
          revision: 2,
          cancelled: false,
          categoryId: 1,
          title: 'Paid',
          completedAt: now - 10 * DAY,
        },
      },
    ])

    // Assert
    expect(await service.markSentBatch('account-a', 16)).toEqual([])
    expect(Object.values((await file.read()).outbox)).toMatchObject([
      { state: 'blocked', failure: 'conflict' },
    ])
  })

  // Value: protects=the category the Dashboard gave a settled task; fails_when=the note's own later move is taken for the task's; no_claim=the server, whose answers are written by hand here.
  test('a task follows the deletion on the Dashboard, also when the writing of that note went elsewhere', async () => {
    // Arrange — the Dashboard deleted "Work" into "General"; the writer then moved the note into "Garden".
    const { service } = await createFixture((workspace) => {
      connect(workspace)
      addGarden(workspace)
      workspace.binding!.deletionReceipts = {
        [categoryUuid(2)]: categoryUuid(1),
      }
      workspace.categories = workspace.categories.filter(
        (category) => category.id !== categoryUuid(2),
      )
      delete workspace.drafts[categoryUuid(2)]
      delete workspace.binding!.serverCategoryIds[categoryUuid(2)]
      workspace.categoryMoves = { [categoryUuid(2)]: categoryUuid(3) }
      workspace.retiredCompletions[id] = retired({
        originalCategoryId: categoryUuid(2),
      })
    })

    // Act
    const { completions } = await service.undoable({ offset: 0, limit: 20 })

    // Assert
    expect(completions).toMatchObject([{ id, categoryId: categoryUuid(1) }])
  })

  // Value: protects=a move to a category that is new on another Mac; fails_when=the unknown category passes for the one the task was in; no_claim=the server, whose answers are written by hand here.
  test('a corrected time still asks when the task is in a category this Mac does not know yet', async () => {
    // Arrange — another Mac moved the task to a new category, the server's 9.
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.completions[id] = completion({
        id,
        title: 'Send the invoice',
        cleared: true,
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: categoryUuid(1),
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      })
    })
    await service.execute({
      type: 'correctTime',
      commandId: randomUUID(),
      completionId: id,
      completedAt: now - 9 * DAY,
    })

    // Act
    await answer(service, 'rejected', { revision: 2, categoryId: 9 })

    // Assert
    const { outbox, completions } = await file.read()
    expect(Object.values(outbox)).toMatchObject([
      { state: 'blocked', failure: 'conflict' },
    ])
    expect(completions[id]!.remote).toMatchObject({
      revision: 2,
      categoryId: categoryUuid(1),
    })
  })

  // Value: protects=the category that Compare versions names; fails_when=a stand-in or an old copy stays after the sync knows better; no_claim=the server, whose answers are written by hand here.
  test.each([
    { copy: 'the same copy', revision: 2 },
    { copy: 'a newer copy', revision: 3 },
  ])(
    'Compare versions names the category of the other Mac once a sync brings $copy with a known one',
    async ({ revision: remoteRevision }) => {
      // Arrange — another Mac moved the task to a new category, the server's 9.
      const { file, service } = await createFixture((workspace) => {
        connect(workspace)
        addGarden(workspace)
        workspace.retiredCompletions[id] = retired()
      })
      await service.execute(move(categoryUuid(2)))
      await answer(service, 'rejected', { revision: 2, categoryId: 9 })
      const { revision } = await file.update((workspace) => {
        const next = structuredClone(workspace)
        next.binding!.serverCategoryIds[categoryUuid(3)] = 9
        return next
      })

      // Act
      await service.checkpoint('account-a', revision, {
        day: '2026-11-03',
        timezone: 'UTC',
        total: 1,
        fetchedAt: now,
        identities: {
          [id]: {
            completionId: id,
            revision: remoteRevision,
            cancelled: false,
            categoryId: 9,
            title: 'Send the invoice',
            completedAt: now - 10 * DAY,
          },
        },
      })

      // Assert — the writer still decides between the own move and that one.
      const { outbox, completions } = await file.read()
      expect(completions[id]).toMatchObject({
        categoryId: categoryUuid(2),
        remote: { revision: remoteRevision, categoryId: categoryUuid(3) },
      })
      expect(Object.values(outbox)).toMatchObject([
        { state: 'blocked', failure: 'conflict' },
      ])
    },
  )

  // Value: protects=the choice the writer made on screen; fails_when=another category than the shown one is taken; no_claim=the server, whose answers are written by hand here.
  test('Keep server is refused when the category behind it is not the one the writer saw', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(2)))
    const { completions } = await answer(service, 'rejected', {
      revision: 2,
      categoryId: 1,
      title: 'Paid',
    })

    // Act
    const choice = service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'server',
      expectedLocalRevision: completions[id]!.revision,
      expectedRemoteRevision: 2,
      expectedRemoteCategoryId: categoryUuid(3),
    })

    // Assert
    await expect(choice).rejects.toThrow('revision-conflict')
    expect(Object.keys((await file.read()).outbox)).toHaveLength(1)
  })

  // Value: protects=a deletion that is still on its way to the server; fails_when=the server's old answer puts the task back into the deleted category; no_claim=the server, whose answers are written by hand here.
  test('a sync before the server knows of a deletion leaves the task in the category that took over', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.completions[id] = completion({
        id,
        title: 'Send the invoice',
        categoryId: categoryUuid(2),
        cleared: true,
        undoUntil: now + DAY,
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: categoryUuid(2),
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      })
    })
    const { revision } = await service.execute(deleteWork())

    // Act — the server still has the task in "Work", its 2.
    await service.checkpoint('account-a', revision, {
      day: '2026-11-03',
      timezone: 'UTC',
      total: 1,
      fetchedAt: now,
      identities: {
        [id]: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: 2,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      },
    })

    // Assert
    expect((await file.read()).completions[id]).toMatchObject({
      categoryId: categoryUuid(1),
      remote: { categoryId: categoryUuid(1) },
    })
  })

  // Value: protects=the category of a task after Keep server; fails_when=the stand-in stays for good; no_claim=the server, whose answers are written by hand here.
  test('a task kept as the other Mac has it goes to that category once this Mac knows it', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(2)))
    const refused = await answer(service, 'rejected', {
      revision: 2,
      categoryId: 3,
    })
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'server',
      expectedLocalRevision: refused.completions[id]!.revision,
      expectedRemoteRevision: 2,
    })
    const { revision } = await file.update((workspace) => {
      const next = structuredClone(workspace)
      addGarden(next)
      // Undo is still possible, so the task stays among the current ones.
      next.completions[id]!.undoUntil = now + DAY
      return next
    })

    // Act
    await service.checkpoint('account-a', revision, {
      day: '2026-11-03',
      timezone: 'UTC',
      total: 1,
      fetchedAt: now,
      identities: {
        [id]: {
          completionId: id,
          revision: 2,
          cancelled: false,
          categoryId: 3,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      },
    })

    // Assert
    expect((await file.read()).completions[id]!.categoryId).toBe(
      categoryUuid(3),
    )
  })

  // Value: protects=a settled task in a category that is new on another Mac; fails_when=it is settled under the note that happens to be on screen; no_claim=the server, whose answers are written by hand here.
  test('a sync that names a category this Mac does not know yet waits for that category', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
    })
    await service.execute(move(categoryUuid(2)))
    const synced = await answer(service, 'applied', {
      revision: 2,
      categoryId: 2,
    })

    // Act
    await service.checkpoint('account-a', synced.revision, {
      day: '2026-11-03',
      timezone: 'UTC',
      total: 1,
      fetchedAt: now,
      identities: {
        [id]: {
          completionId: id,
          revision: 3,
          cancelled: false,
          categoryId: 9,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      },
    })

    // Assert — not "General", which is only the note on screen, and not settled for good.
    expect(
      (await service.undoable({ offset: 0, limit: 20 })).completions,
    ).toMatchObject([{ id, categoryId: categoryUuid(2) }])
    expect((await file.read()).retiredCompletions).toEqual({})
  })

  // Value: protects=the category that a task's first upload will name; fails_when=Details shows another one than the upload uses; no_claim=the server, whose answers are written by hand here.
  test('an old task that was never sent stays with the writing of its note, not with the deletion on the Dashboard', async () => {
    // Arrange — the Dashboard deleted "Work" into "General"; the writer then moved the note into "Garden".
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      addGarden(workspace)
      workspace.completions[id] = completion({
        id,
        categoryId: categoryUuid(2),
      })
    })
    await service.archiveSettled()
    await file.update((workspace) => {
      const next = structuredClone(workspace)
      next.binding!.deletionReceipts = { [categoryUuid(2)]: categoryUuid(1) }
      next.categoryMoves = { [categoryUuid(2)]: categoryUuid(3) }
      next.categories = next.categories.filter(
        (category) => category.id !== categoryUuid(2),
      )
      delete next.drafts[categoryUuid(2)]
      delete next.binding!.serverCategoryIds[categoryUuid(2)]
      return next
    })

    // Act
    const { completions } = await service.undoable({ offset: 0, limit: 20 })

    // Assert
    expect(completions).toMatchObject([{ id, categoryId: categoryUuid(3) }])
  })

  test('an undone task, an unknown task and a category that is gone are refused', async () => {
    // Arrange
    const { service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        cancelled: true,
        restored: true,
      })
    })

    // Act / Assert — one after another, so every refusal is awaited when it comes.
    await expect(service.execute(move(categoryUuid(2)))).rejects.toThrow(
      'record-unavailable',
    )
    await expect(
      service.execute({
        ...move(categoryUuid(2)),
        completionId: '00000000-0000-4000-8000-00000000c0ff',
      }),
    ).rejects.toThrow('record-unavailable')
    await expect(
      service.execute(move('00000000-0000-4000-8000-00000000c0fe')),
    ).rejects.toThrow('category-unavailable')
  })

  /** A task whose two versions the writer has not compared yet. */
  const inConflict = (workspace: OfflineWorkspace): void => {
    connect(workspace)
    workspace.completions[id] = completion({
      id,
      title: 'Send the invoice',
      revision: 2,
      remote: {
        completionId: id,
        revision: 3,
        cancelled: false,
        categoryId: categoryUuid(1),
        title: 'Send the invoice to Mia',
        completedAt: now - DAY,
      },
    })
    const operationId = randomUUID()
    workspace.outbox[operationId] = {
      state: 'blocked',
      failure: 'conflict',
      operation: {
        operationId,
        completionId: id,
        deviceId: workspace.deviceId,
        revision: 2,
        expectedRemoteRevision: 1,
        kind: 'correctTime',
        categoryId: categoryUuid(1),
        title: 'Send the invoice',
        completedAt: now - 10 * DAY,
        originalCompletedAt: now - 10 * DAY,
        timezone: 'Asia/Tokyo',
      },
    }
  }

  // Value: protects=the version of a task that another Mac wrote; fails_when=a move or a new time drops the conflict before the writer compared both; no_claim=the words in the dialog, which NativeDetails shows.
  test.each([
    { change: 'moved', command: () => move(categoryUuid(2)) },
    {
      change: 'given another time',
      command: () => ({
        type: 'correctTime',
        commandId: randomUUID(),
        completionId: id,
        completedAt: now - 2 * DAY,
      }),
    },
  ])(
    'a task with two versions is not $change before one is chosen',
    async ({ command }) => {
      // Arrange
      const { file, service } = await createFixture(inConflict)

      // Act
      const change = service.execute(command())

      // Assert
      await expect(change).rejects.toThrow('conflict-open')
      const { completions, outbox } = await file.read()
      expect(completions[id]).toMatchObject({
        revision: 2,
        remote: { title: 'Send the invoice to Mia' },
      })
      expect(Object.values(outbox)).toMatchObject([{ failure: 'conflict' }])
    },
  )

  // Value: protects=the writing of a category that took over another one; fails_when=repairing the old one empties it; no_claim=none beyond protects.
  test('a repair of a category that is gone leaves the one that took it over', async () => {
    // Arrange — "Work" was deleted into "General".
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      addGarden(workspace)
      workspace.categoryMoves = { [categoryUuid(2)]: categoryUuid(1) }
      workspace.categories = workspace.categories.filter(
        (category) => category.id !== categoryUuid(2),
      )
      delete workspace.drafts[categoryUuid(2)]
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
      ]
    })

    // Act
    const repair = service.execute({
      type: 'moveCategory',
      commandId: randomUUID(),
      sourceId: categoryUuid(2),
      destinationId: categoryUuid(3),
    })

    // Assert
    await expect(repair).rejects.toThrow('category-unavailable')
    const workspace = await file.read()
    expect(workspace.categories.map(({ id: key }) => key)).toContain(
      categoryUuid(1),
    )
    expect(noteText(workspace)).toEqual(['Buy milk'])
  })

  const record = (categoryId: string, isDefaultCategory?: boolean) => ({
    type: 'recordCompletedTask',
    commandId: randomUUID(),
    completionId: id,
    categoryId,
    ...(isDefaultCategory ? { isDefaultCategory } : {}),
    title: 'Send the invoice',
    completedAt: now - 10 * DAY,
    timezone: 'Asia/Tokyo',
  })

  // Value: protects=an agent that lost the answer and asks again; fails_when=the task is there twice, comes back after an Undo, or the agent is told to use a new id; no_claim=the agent itself.
  test.each([
    { state: 'archived', category: categoryUuid(1), isDefault: false },
    { state: 'archived', category: categoryUuid(2), isDefault: true },
    { state: 'undone', category: categoryUuid(1), isDefault: false },
  ])(
    'the same task sent again changes nothing when it is $state (without a category: $isDefault)',
    async ({ state, category, isDefault }) => {
      // Arrange
      const { file, archive, service } = await createFixture((workspace) => {
        workspace.completions[id] = completion({
          id,
          title: 'Send the invoice',
          rawText: 'Send the invoice',
          ...(state === 'undone' ? { cancelled: true, restored: true } : {}),
        })
      })
      await service.archiveSettled()
      const before = await archive.read()

      // Act
      await service.execute(record(category, isDefault))

      // Assert
      expect((await file.read()).completions[id]).toBeUndefined()
      expect((await archive.read()).completions).toEqual(before.completions)
    },
  )

  // Value: protects=an agent that lost the answer before the category was deleted; fails_when=it is told that nothing was recorded; no_claim=the agent itself.
  test('the same task sent again succeeds also when its category is gone', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        categoryId: categoryUuid(1),
        originalCategoryId: categoryUuid(2),
        rawText: 'Send the invoice',
      })
      workspace.categoryMoves = { [categoryUuid(2)]: categoryUuid(1) }
      workspace.categories = workspace.categories.filter(
        (category) => category.id !== categoryUuid(2),
      )
      delete workspace.drafts[categoryUuid(2)]
    })

    // Act
    await service.execute(record(categoryUuid(2)))

    // Assert
    expect(Object.keys((await file.read()).completions)).toEqual([id])
  })

  // Value: protects=clearing a finished line after its task moved; fails_when=CoreLive says it is cleared and the line stays; no_claim=none beyond protects.
  test('the finished line of a task that was retired can be cleared after a move', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
        {
          id: randomUUID(),
          text: '- [x] Send the invoice',
          completionId: id,
        },
      ]
    })
    await service.execute(move(categoryUuid(2)))

    // Act
    await service.execute({
      type: 'clear',
      commandId: randomUUID(),
      completionId: id,
    })

    // Assert
    expect(noteText(await file.read())).toEqual(['Buy milk'])
  })

  // Value: protects=a line that the writer keeps although the dashboard canceled its task; fails_when=it appears in the category's note while the finished line stays in the old one; no_claim=none beyond protects.
  test('keeping this Mac’s version puts the text back where its finished line is', async () => {
    // Arrange — finished in "General", moved to "Work", then canceled on the dashboard.
    const { file, service } = await createFixture((workspace) => {
      inConflict(workspace)
      const task = workspace.completions[id]!
      task.categoryId = categoryUuid(2)
      task.rawText = '- [ ] Send the invoice'
      task.remote!.cancelled = true
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: task.lineId, text: '- [x] Send the invoice', completionId: id },
      ]
    })

    // Act
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'local',
      expectedLocalRevision: 2,
      expectedRemoteRevision: 3,
    })

    // Assert
    const workspace = await file.read()
    expect(noteText(workspace)).toEqual(['- [ ] Send the invoice'])
    expect(workspace.drafts[categoryUuid(2)]!.rows).toMatchObject([
      { text: '' },
    ])
  })

  // Value: protects=today's number on this Mac; fails_when=an Undo of an older task makes it fall to this Mac's own count; no_claim=the dashboard's own number.
  test('undoing a task from an earlier day leaves the account’s number for today', async () => {
    // Arrange — 12 tasks today in the account, none of them on this Mac.
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      const today = workspaceToday(workspace, now, 'Asia/Tokyo')
      workspace.checkpoint = {
        day: today.day,
        timezone: today.timezone,
        total: 12,
        fetchedAt: now,
        identities: {},
      }
      workspace.retiredCompletions[id] = retired()
    })

    // Act
    await service.execute(undo())

    // Assert
    expect(workspaceToday(await file.read(), now, 'Asia/Tokyo')).toMatchObject({
      total: 12,
      scope: 'account',
    })
  })

  // Value: protects=undoing a task whose category the old format lost; fails_when=Undo is refused for good or the text goes to a note that nobody can open; no_claim=the import from the old format.
  test('a task from a lost category goes back into the default category', async () => {
    // Arrange
    const lost = categoryUuid(9)
    const { file, service } = await createFixture((workspace) => {
      workspace.categories.push({
        ...workspace.categories[0]!,
        id: lost,
        name: 'Earlier category',
        isDefault: false,
        historical: true,
      })
      workspace.completions[id] = completion({
        id,
        categoryId: lost,
        originalCategoryId: lost,
        rawText: 'Send the invoice',
      })
    })

    // Act
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toContain('Send the invoice')
  })

  // Value: protects=asking for the same Undo twice, and tasks the dashboard canceled; fails_when=the second request fails, or a canceled task comes back; no_claim=records from before this mark, which are refused.
  test('a second Undo of a task that has synced meanwhile changes nothing', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired({
        cancelled: true,
        restored: true,
      })
    })
    const before = noteText(await file.read())

    // Act
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toEqual(before)
  })

  test('a task that the dashboard canceled is not undone from the archive', async () => {
    // Arrange
    const { service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({ id, cancelled: true })
    })
    await service.archiveSettled()

    // Act
    const late = service.execute(undo())

    // Assert
    await expect(late).rejects.toThrow('record-unavailable')
  })

  // Value: protects=an Undo after the dashboard deleted the category; fails_when=the cancellation names a category that the dashboard does not have; no_claim=the upload.
  test('an Undo names the category that took over on the dashboard', async () => {
    // Arrange — the dashboard deleted "Work" into "General"; its note still has writing here.
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.binding!.deletionReceipts = {
        [categoryUuid(2)]: categoryUuid(1),
      }
      workspace.completions[id] = completion({
        id,
        categoryId: categoryUuid(2),
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: categoryUuid(2),
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      })
    })

    // Act
    await service.execute(undo())

    // Assert
    expect((await file.read()).completions[id]!.categoryId).toBe(
      categoryUuid(1),
    )
  })

  // Value: protects=a finished line whose file another app changed; fails_when=loading the file cuts the line from its task, so Undo adds a second line; no_claim=none beyond protects.
  test('loading a changed file keeps the task of a finished line', async () => {
    // Arrange
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Send the invoice',
      })
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: lineId, text: '- [x] Send the invoice', completionId: id },
      ]
    })

    // Act
    await service.execute({
      type: 'fileLoaded',
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      text: '- [x] Send the invoice\nA line from another app',
      file: {
        path: '/Users/me/plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
      },
    })
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toEqual([
      '- [ ] Send the invoice',
      'A line from another app',
    ])
  })

  // Value: protects=the version of a task that another Mac wrote; fails_when=deleting the category or moving its writing sends this Mac's version unseen; no_claim=the upload.
  test.each([
    {
      change: 'its category is deleted',
      type: 'categoryDelete' as const,
      isRemoved: false,
    },
    {
      change: 'the writing of its removed category is moved',
      type: 'moveCategory' as const,
      isRemoved: true,
    },
  ])(
    'the two versions of a task still wait for a choice after $change',
    async ({ type, isRemoved }) => {
      // Arrange
      const { file, service } = await createFixture((workspace) => {
        inConflict(workspace)
        workspace.completions[id]!.categoryId = categoryUuid(2)
        workspace.categories[1]!.removed = isRemoved
      })

      // Act
      await service.execute(
        type === 'categoryDelete'
          ? {
              type,
              commandId: randomUUID(),
              categoryId: categoryUuid(2),
              destinationId: categoryUuid(1),
            }
          : {
              type,
              commandId: randomUUID(),
              sourceId: categoryUuid(2),
              destinationId: categoryUuid(1),
            },
      )

      // Assert
      const { completions, outbox } = await file.read()
      expect(completions[id]).toMatchObject({
        revision: 2,
        categoryId: categoryUuid(1),
        remote: { title: 'Send the invoice to Mia' },
      })
      expect(Object.values(outbox)).toMatchObject([{ failure: 'conflict' }])
    },
  )

  // Value: protects=a category that is in use; fails_when=an agent's repair takes it away with its writing; no_claim=categoryDelete, which has its own checks.
  test.each([
    { which: 'the default category', source: 1, destination: 2 },
    { which: 'another category', source: 2, destination: 1 },
  ])(
    'moving the writing of $which, which is in use, is refused',
    async ({ source, destination }) => {
      // Arrange
      const { file, service } = await createFixture((workspace) => {
        workspace.drafts[categoryUuid(source)]!.rows = [
          { id: randomUUID(), text: 'Buy milk' },
        ]
      })
      const before = await file.read()

      // Act
      const repair = service.execute({
        type: 'moveCategory',
        commandId: randomUUID(),
        sourceId: categoryUuid(source),
        destinationId: categoryUuid(destination),
      })

      // Assert
      await expect(repair).rejects.toThrow('category-unavailable')
      expect(await file.read()).toEqual(before)
    },
  )

  test('the same move of a removed category sent again changes nothing', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.categories[1]!.removed = true
      workspace.drafts[categoryUuid(2)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
      ]
    })
    const repair = {
      type: 'moveCategory',
      sourceId: categoryUuid(2),
      destinationId: categoryUuid(1),
    }
    await service.execute({ ...repair, commandId: randomUUID() })
    const before = noteText(await file.read())

    // Act
    await service.execute({ ...repair, commandId: randomUUID() })

    // Assert
    expect(before).toContain('Buy milk')
    expect(noteText(await file.read())).toEqual(before)
  })

  // Value: protects=recording finished work while the old archive is damaged; fails_when=agents and Chrome are refused; no_claim=repairing the archive.
  test('a new task is recorded although the archive cannot be read', async () => {
    // Arrange
    const old = completion()
    const { service, directory, file } = await createFixture((workspace) => {
      workspace.completions[old.id] = old
    })
    await service.archiveSettled()
    for (const name of await readdir(directory))
      if (name.startsWith(DEVICE_ARCHIVE_FILE_NAME))
        await writeFile(join(directory, name), 'not a workspace')
    const reopened = new WorkspaceService(
      file,
      () => now,
      randomUUID,
      new AtomicWorkspaceFile({
        directory,
        ownerId: DEVICE_OWNER_ID,
        fileName: DEVICE_ARCHIVE_FILE_NAME,
        parse: WorkspaceArchiveSchema.parse,
      }),
    )

    // Act
    await reopened.execute(record(categoryUuid(1)))

    // Assert
    expect(Object.keys((await file.read()).completions)).toEqual([id])
  })

  // Value: protects=an Undo that also reaches the dashboard; fails_when=the text goes to a note that nobody can open, or the cancellation names a category without a place there; no_claim=the import from the old format.
  test('a synced task from a lost category goes back into the default one, also with its finished line in the old note', async () => {
    // Arrange
    const lost = categoryUuid(9)
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.categories.push({
        ...workspace.categories[0]!,
        id: lost,
        name: 'Earlier category',
        isDefault: false,
        historical: true,
      })
      workspace.drafts[lost] = {
        revision: 0,
        rows: [
          { id: randomUUID(), text: 'Send the invoice', completionId: id },
        ],
      }
      workspace.completions[id] = completion({
        id,
        categoryId: lost,
        originalCategoryId: lost,
        rawText: 'Send the invoice',
        remote: {
          completionId: id,
          revision: 1,
          cancelled: false,
          categoryId: lost,
          title: 'Send the invoice',
          completedAt: now - 10 * DAY,
        },
      })
    })

    // Act
    await service.execute(undo())

    // Assert
    const workspace = await file.read()
    expect(noteText(workspace)).toContain('Send the invoice')
    expect(workspace.completions[id]!.categoryId).toBe(categoryUuid(1))
  })

  // Value: protects=a task the dashboard canceled; fails_when=an agent brings it back before it retires; no_claim=none beyond protects.
  test('a task that the dashboard canceled a moment ago is not undone either', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({ id, cancelled: true })
    })
    const before = noteText(await file.read())

    // Act
    const late = service.execute(undo())

    // Assert
    await expect(late).rejects.toThrow('record-unavailable')
    expect(noteText(await file.read())).toEqual(before)
  })

  // Value: protects=an Undo after the writer kept the dashboard's version; fails_when=the earlier Undo still counts, so the button does nothing; no_claim=how the conflict arose.
  test('a task that counts again after a choice can be undone again', async () => {
    // Arrange — undone here while the dashboard changed it.
    const { file, service } = await createFixture((workspace) => {
      inConflict(workspace)
      Object.assign(workspace.completions[id]!, {
        cancelled: true,
        restored: true,
        rawText: 'Send the invoice',
      })
    })
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'server',
      expectedLocalRevision: 2,
      expectedRemoteRevision: 3,
    })

    // Act
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toContain('Send the invoice')
    expect((await file.read()).completions[id]!.cancelled).toBe(true)
  })

  // Value: protects=a note with one line for one task; fails_when=the second Undo adds the line that is still there again; no_claim=how the conflict arose.
  test('a second Undo leaves the line that the first one put back', async () => {
    // Arrange — finished, undone here, and meanwhile changed on the dashboard.
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Send the invoice',
      })
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: lineId, text: '- [x] Send the invoice', completionId: id },
      ]
    })
    await service.execute(undo())
    await file.update((workspace) => {
      const next = structuredClone(workspace)
      const other = structuredClone(workspace)
      inConflict(other)
      next.revision++
      next.outbox = other.outbox
      next.completions[id]!.remote = other.completions[id]!.remote
      return next
    })
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'server',
      expectedLocalRevision: (await file.read()).completions[id]!.revision,
      expectedRemoteRevision: 3,
    })

    // The task counts again, so its line is a finished one, also after the task has retired.
    expect(noteText(await file.read())).toEqual(['- [x] Send the invoice'])

    // Act
    await service.execute(undo())

    // Assert
    const workspace = await file.read()
    expect(noteText(workspace)).toEqual(['- [ ] Send the invoice'])
    expect(workspace.completions[id]!.cancelled).toBe(true)
  })

  // Value: protects=the words that another Mac gave a task; fails_when=an Undo cancels both versions and the other text is gone; no_claim=the list of preserved writing.
  test('an Undo of a task with two versions keeps the other text', async () => {
    // Arrange
    const { file, service } = await createFixture(inConflict)

    // Act
    await service.execute(undo())

    // Assert
    const { recoveryCopies, completions } = await file.read()
    expect(completions[id]!.cancelled).toBe(true)
    expect(recoveryCopies).toMatchObject([
      { text: 'Send the invoice to Mia', categoryId: categoryUuid(1) },
    ])
  })

  // Value: protects=a conflict without the dashboard's version; fails_when=the task can neither be compared nor changed; no_claim=why the dashboard sent none.
  test('a task whose other version is unknown can be moved', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      inConflict(workspace)
      workspace.completions[id]!.remote = null
    })

    // Act
    await service.execute(move(categoryUuid(2)))

    // Assert
    expect((await file.read()).completions[id]!.categoryId).toBe(
      categoryUuid(2),
    )
  })

  // Value: protects=a task whose category the dashboard refused; fails_when=choosing the category that took over reports success and sends nothing; no_claim=the dialog, which NativeEditor covers.
  test('choosing the category a refused task is in sends it again', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      inConflict(workspace)
      Object.values(workspace.outbox)[0]!.failure = 'category-removed'
    })

    // Act
    await service.execute(move(categoryUuid(1)))

    // Assert
    const { completions, outbox } = await file.read()
    expect(completions[id]!.revision).toBeGreaterThan(3)
    expect(Object.values(outbox)).toEqual([])
  })

  // Value: protects=a finished line whose task has synced; fails_when=an agent can clear it only for a moment; no_claim=none beyond protects.
  test('the finished line of a retired task can be cleared', async () => {
    // Arrange
    const { file, service } = await createFixture((workspace) => {
      connect(workspace)
      workspace.retiredCompletions[id] = retired()
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
        { id: randomUUID(), text: '- [x] Send the invoice', completionId: id },
      ]
    })

    // Act
    await service.execute({
      type: 'clear',
      commandId: randomUUID(),
      completionId: id,
    })

    // Assert
    expect(noteText(await file.read())).toEqual(['Buy milk'])
  })

  // Value: protects=the task of a finished line that has a twin; fails_when=loading the file gives the task to the wrong one of two equal lines; no_claim=none beyond protects.
  test('of two equal lines, the one still in its place keeps its task', async () => {
    // Arrange
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Run',
      })
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: '- [x] Run' },
        { id: randomUUID(), text: '# Today' },
        { id: lineId, text: '- [x] Run', completionId: id },
      ]
    })

    // Act — another app deleted the first line.
    await service.execute({
      type: 'fileLoaded',
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      text: '# Today\n- [x] Run',
      file: {
        path: '/Users/me/plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
      },
    })
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toEqual(['# Today', '- [ ] Run'])
  })

  test('of two equal lines under two headings, the one under its own heading keeps its task', async () => {
    // Arrange
    const lineId = randomUUID()
    const rows = ['# Work', '- [x] Run', '# Home', '- [x] Run', 'The end']
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Run',
      })
      workspace.drafts[categoryUuid(1)]!.rows = rows.map((text, index) =>
        index === 1
          ? { id: lineId, text, completionId: id }
          : { id: randomUUID(), text },
      )
    })

    // Act — another app deleted the first part and changed the last line.
    await service.execute({
      type: 'fileLoaded',
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      text: '# Home\n- [x] Run\nThe very end',
      file: {
        path: '/Users/me/plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
      },
    })
    await service.execute({
      type: 'clear',
      commandId: randomUUID(),
      completionId: id,
    })

    // Assert
    expect(noteText(await file.read())).toEqual([
      '# Home',
      '- [x] Run',
      'The very end',
    ])
  })

  test('a finished line that another app moved keeps its task', async () => {
    // Arrange
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Run',
      })
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
        { id: randomUUID(), text: 'Read' },
        { id: lineId, text: '- [x] Run', completionId: id },
      ]
    })

    // Act
    await service.execute({
      type: 'fileLoaded',
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      text: 'Read\n- [x] Run\nBuy milk',
      file: {
        path: '/Users/me/plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
      },
    })
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toEqual([
      'Read',
      '- [ ] Run',
      'Buy milk',
    ])
  })

  test('two equal finished lines keep their own tasks when another line moves', async () => {
    // Arrange
    const secondId = '00000000-0000-4000-8000-00000000c003'
    const lines = [
      { text: '# Work' },
      { text: '- [x] Run', completionId: id },
      { text: '---' },
      { text: '# Home' },
      { text: '- [x] Run', completionId: secondId },
      { text: 'The end' },
    ].map((line) => ({ id: randomUUID(), ...line }))
    const { file, service } = await createFixture((workspace) => {
      for (const { id: lineId, completionId } of lines)
        if (completionId)
          workspace.completions[completionId] = completion({
            id: completionId,
            lineId,
            rawText: '- [ ] Run',
          })
      workspace.drafts[categoryUuid(1)]!.rows = lines
    })

    // Act
    await service.execute({
      type: 'fileLoaded',
      commandId: randomUUID(),
      categoryId: categoryUuid(1),
      text: '---\n# Work\n- [x] Run\n# Home\n- [x] Run\nThe very end',
      file: {
        path: '/Users/me/plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
      },
    })
    await service.execute(undo())

    // Assert
    expect(noteText(await file.read())).toEqual([
      '---',
      '# Work',
      '- [ ] Run',
      '# Home',
      '- [x] Run',
      'The very end',
    ])
  })

  // Value: protects=a line that the writer opened again by hand; fails_when=Undo adds it a second time; no_claim=none beyond protects.
  test('an Undo of a line that is open again already adds no second one', async () => {
    // Arrange
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      workspace.completions[id] = completion({
        id,
        lineId,
        rawText: '- [ ] Run',
      })
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: lineId, text: '- [ ] Run' },
      ]
    })

    // Act
    await service.execute(undo())

    // Assert
    const workspace = await file.read()
    expect(noteText(workspace)).toEqual(['- [ ] Run'])
    expect(workspace.completions[id]!.cancelled).toBe(true)
  })

  // Value: protects=the line of a task that counts again after a choice; fails_when=it stays open in the note it was written in, or cannot be cleared; no_claim=how the conflict arose.
  test('the line of an undone task is finished again when the dashboard’s version is kept, also in another note', async () => {
    // Arrange — written in "General", moved to "Work", undone, and meanwhile changed on the dashboard.
    const lineId = randomUUID()
    const { file, service } = await createFixture((workspace) => {
      inConflict(workspace)
      Object.assign(workspace.completions[id]!, {
        lineId,
        categoryId: categoryUuid(2),
        rawText: '- [ ] Send the invoice',
        cancelled: true,
        restored: true,
        cleared: true,
      })
      workspace.completions[id]!.remote!.categoryId = categoryUuid(2)
      workspace.drafts[categoryUuid(1)]!.rows = [
        { id: randomUUID(), text: 'Buy milk' },
        { id: lineId, text: '- [ ] Send the invoice' },
      ]
    })

    // Act
    await service.execute({
      type: 'resolveConflict',
      commandId: randomUUID(),
      completionId: id,
      choice: 'server',
      expectedLocalRevision: 2,
      expectedRemoteRevision: 3,
    })
    const chosen = noteText(await file.read())
    await service.execute({
      type: 'clear',
      commandId: randomUUID(),
      completionId: id,
    })

    // Assert
    expect(chosen).toEqual(['Buy milk', '- [x] Send the invoice'])
    expect(noteText(await file.read())).toEqual(['Buy milk'])
  })
})

// Value: protects=one line for one finished thing, also when its record is short or old; fails_when=the record does not say whether the line is still there, and Undo adds the words again; no_claim="Clear finished lines", which takes lines out by itself.
test.each(['in the archive', 'confirmed by the dashboard'] as const)(
  '%s: Undo changes nothing after the line was split and joined again',
  async (kind) => {
    // Arrange
    const old = completion({ title: 'Tea', rawText: 'Tea' })
    const { file, service } = await createFixture((workspace) => {
      workspace.drafts[categoryUuid(1)]!.rows = [
        // The joined line is a new row, and no row has the record.
        { id: randomUUID(), text: '- [x] Tea' },
        { id: randomUUID(), text: 'Read' },
      ]
      if (kind === 'in the archive') workspace.completions[old.id] = old
      else
        workspace.retiredCompletions[old.id] = {
          completedAt: now,
          originalCompletedAt: now,
          originalCategoryId: categoryUuid(1),
          timezone: 'Asia/Tokyo',
          cancelled: false,
          revision: 1,
          remoteRevision: 1,
          title: 'Tea',
          rawText: 'Tea',
        }
    })
    await service.archiveSettled()

    // Act
    const undo = service.execute({
      type: 'undo',
      commandId: randomUUID(),
      completionId: old.id,
    })

    // Assert
    await expect(undo).rejects.toMatchObject({ reason: 'invalid-row' })
    expect(noteText(await file.read())).toEqual(['- [x] Tea', 'Read'])
    expect((await service.undoable({ offset: 0, limit: 10 })).total).toBe(1)
  },
)

// Value: protects=a line that an agent cleared away; fails_when=the same words in another note, such as a list from a file, count as its line, and Undo refuses; no_claim=a line that somebody cut out.
test('Undo writes a cleared line back although another note has a finished row with the same words', async () => {
  // Arrange
  const cleared = completion({ title: 'Tea', rawText: 'Tea', cleared: true })
  const { file, service } = await createFixture((workspace) => {
    workspace.completions[cleared.id] = cleared
    workspace.drafts[categoryUuid(2)]!.rows = [
      { id: randomUUID(), text: '- [x] Tea' },
    ]
  })

  // Act
  await service.execute({
    type: 'undo',
    commandId: randomUUID(),
    completionId: cleared.id,
  })

  // Assert
  expect(noteText(await file.read())).toEqual(['Tea'])
})
