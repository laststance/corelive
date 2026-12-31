/**
 * @fileoverview A Mac whose account was deleted goes on with another account.
 *
 * The files are real. The new account is a list that takes what the usual upload sends.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CompletionSyncOperation } from '@corelive/desktop-contract/offline-workspace'
import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  WorkspaceArchiveSchema,
  type OfflineCompletion,
  type OfflineWorkspace,
  type RetiredCompletion,
  type WorkspaceArchive,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { finishedDay, finishedYear } from './finishedLines'
import { workspaceToday } from './workspaceCounts'
import { WorkspaceService } from './WorkspaceService'

const directories: string[] = []
const now = Date.UTC(2027, 0, 1, 12)
const DAY = 24 * 60 * 60 * 1000
const GENERAL = categoryUuid(1)
const WORK = categoryUuid(2)
const HOME = categoryUuid(3)

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (path) => rm(path, { recursive: true })),
  )
})

/** A finished line of ten days ago that never went anywhere. */
function line(overrides: Partial<OfflineCompletion>): OfflineCompletion {
  const completedAt = overrides.completedAt ?? now - 10 * DAY
  const title = overrides.title ?? 'A line'
  return {
    id: randomUUID(),
    categoryId: GENERAL,
    originalCategoryId: GENERAL,
    title,
    rawText: title,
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
    cleared: true,
    ...overrides,
  }
}

/** A line that the deleted account had too. */
function sentLine(overrides: Partial<OfflineCompletion>): OfflineCompletion {
  const record = line(overrides)
  return {
    ...record,
    remote: {
      completionId: record.id,
      revision: record.revision,
      cancelled: record.cancelled,
      categoryId: record.categoryId,
      title: record.title,
      completedAt: record.completedAt,
      ...overrides.remote,
    },
  }
}

/** What is left of a line after the deleted account had confirmed it. */
function shortened(overrides: Partial<RetiredCompletion>): RetiredCompletion {
  const completedAt = overrides.completedAt ?? now - 10 * DAY
  return {
    completedAt,
    originalCompletedAt: completedAt,
    originalCategoryId: GENERAL,
    categoryId: GENERAL,
    timezone: 'Asia/Tokyo',
    cancelled: false,
    revision: 1,
    remoteRevision: 1,
    title: 'A line',
    rawText: 'A line',
    ...overrides,
  }
}

/** Opens the two files of a Mac, as a start of CoreLive does. */
function openMac(directory: string) {
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  const archive = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_ARCHIVE_FILE_NAME,
    parse: WorkspaceArchiveSchema.parse,
  })
  const service = new WorkspaceService(file, () => now, randomUUID, archive)
  return { file, archive, service }
}

/** Writes the two files of a Mac that belongs to `deleted@example.com`. */
async function createMac(
  seed: (workspace: OfflineWorkspace, archive: WorkspaceArchive) => void,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-forget-'))
  directories.push(directory)
  const { file, archive, service } = openMac(directory)
  const workspace = buildDeviceWorkspace({
    categoryNames: ['General', 'Work', 'Home'],
    notes: { 1: 'One\n- [x] Two\n  three ', 2: 'Räume & 日本' },
    boundAccountId: 'user_deleted',
    displayEmail: 'deleted@example.com',
  })
  const settled: WorkspaceArchive = {
    version: 1,
    ownerId: DEVICE_OWNER_ID,
    completions: {},
    retiredCompletions: {},
  }
  seed(workspace, settled)
  await file.initialize(workspace)
  await archive.initialize(settled)
  return {
    file,
    archive,
    service,
    reopen: () => openMac(directory).service,
  }
}

/** Runs the usual upload to the new account until nothing is left, and returns everything that was sent. */
async function upload(
  service: WorkspaceService,
): Promise<CompletionSyncOperation[]> {
  await service.reconcileCategories({
    accountId: 'user_new',
    displayEmail: 'new@example.com',
    categories: [
      {
        id: 71,
        name: 'General',
        color: 'blue',
        isDefault: true,
        parentId: null,
        removed: false,
      },
      {
        id: 72,
        name: 'Work',
        color: 'green',
        isDefault: false,
        parentId: null,
        removed: false,
      },
      {
        id: 73,
        name: 'Home',
        color: 'green',
        isDefault: false,
        parentId: null,
        removed: false,
      },
    ],
    deletions: [],
  })
  const sent: CompletionSyncOperation[] = []
  for (;;) {
    const batch = await service.markSentBatch('user_new', 2)
    if (!batch.length) return sent
    const operations = batch.map(({ wire }) => wire!)
    sent.push(...operations)
    await service.acceptReceipts(
      'user_new',
      operations.map((operation) => ({
        operationId: operation.operationId,
        completionId: operation.completionId,
        revision: operation.revision,
        status: 'applied',
        projection: {
          completionId: operation.completionId,
          revision: operation.revision,
          cancelled: operation.kind === 'cancel',
          categoryId: operation.categoryId,
          title: operation.title,
          completedAt: operation.completedAt,
        },
      })),
    )
  }
}

// Value: protects=every finished line of the Mac reaches the new account once, as it was; fails_when=a line of one of the two files is missing, comes twice, or changes its text, time or category; no_claim=the server, which is a list here.
test('every finished line goes to the new account once, wherever the Mac keeps it', async () => {
  // Arrange
  const neverSent = line({ title: 'Never sent', categoryId: WORK })
  const sent = sentLine({ title: 'Sent', revision: 3 })
  const oldNeverSent = line({ title: 'Old, never sent' })
  const oldSent = sentLine({ title: 'Old, sent' })
  const recentId = randomUUID()
  const oldId = randomUUID()
  const { service } = await createMac((workspace, archive) => {
    workspace.completions = { [neverSent.id]: neverSent, [sent.id]: sent }
    workspace.retiredCompletions = {
      [recentId]: shortened({ title: 'Confirmed', completedAt: now - DAY }),
    }
    archive.completions = {
      [oldNeverSent.id]: oldNeverSent,
      [oldSent.id]: oldSent,
    }
    archive.retiredCompletions = {
      [oldId]: shortened({
        title: 'Old, confirmed',
        categoryId: WORK,
        revision: 2,
        remoteRevision: 4,
      }),
    }
  })

  // Act
  await service.forgetAccount('user_deleted')
  const waiting = await service.pendingTotal()
  const operations = await upload(service)

  // Assert
  expect(waiting).toBe(6)
  expect(
    operations
      .map(({ completionId, kind, title, completedAt, categoryId }) => [
        title,
        completionId,
        kind,
        completedAt,
        categoryId,
      ])
      .sort(),
  ).toEqual([
    ['Confirmed', recentId, 'create', now - DAY, 71],
    ['Never sent', neverSent.id, 'create', now - 10 * DAY, 72],
    ['Old, confirmed', oldId, 'create', now - 10 * DAY, 72],
    ['Old, never sent', oldNeverSent.id, 'create', now - 10 * DAY, 71],
    ['Old, sent', oldSent.id, 'create', now - 10 * DAY, 71],
    ['Sent', sent.id, 'create', now - 10 * DAY, 71],
  ])
  expect(
    operations.every(
      ({ expectedRemoteRevision }) => expectedRemoteRevision === 0,
    ),
  ).toBe(true)
})

// Value: protects=what a person took back or removed; fails_when=an undone line, a line that was removed in the deleted account, or a line without words is sent; no_claim=none beyond protects.
test('an undone line, a removed line and a line without words stay on the Mac', async () => {
  // Arrange
  const undone = sentLine({ title: 'Undone', cancelled: true, restored: true })
  const undoneAndSettled = randomUUID()
  const removed = randomUUID()
  const wordless = randomUUID()
  const { service, archive, file } = await createMac((workspace, settled) => {
    workspace.completions = { [undone.id]: undone }
    settled.retiredCompletions = {
      [undoneAndSettled]: shortened({
        title: 'Undone before',
        cancelled: true,
        restored: true,
      }),
      [removed]: shortened({ title: 'Removed', cancelled: true }),
      [wordless]: shortened({ title: undefined, rawText: undefined }),
    }
  })
  const year = async () =>
    finishedYear(await file.read(), await archive.read(), {
      lastDay: '2027-01-01',
      timezone: 'Asia/Tokyo',
    })
  const before = await year()

  // Act
  await service.forgetAccount('user_deleted')
  const operations = await upload(service)

  // Assert
  expect(operations).toEqual([])
  expect(before).toEqual({ days: [{ day: '2026-12-22', count: 1 }], total: 1 })
  expect(await year()).toEqual(before)
})

// Value: protects=the notes; fails_when=a character, the order or the revision of a row changes, or the chosen category does; no_claim=none beyond protects.
test('the notes are the same to the last character', async () => {
  // Arrange
  const { service, file } = await createMac((workspace) => {
    const sent = sentLine({ title: 'Two' })
    workspace.completions = { [sent.id]: sent }
    workspace.selectedCategoryId = WORK
  })
  const before = await file.read()

  // Act
  await service.forgetAccount('user_deleted')
  await upload(service)

  // Assert
  const after = await file.read()
  expect(after.drafts).toEqual(before.drafts)
  expect(
    [GENERAL, WORK].map((id) => [
      after.drafts[id]?.revision,
      after.drafts[id]?.rows.map(({ text }) => text),
    ]),
  ).toEqual([
    [0, ['One', '- [x] Two', '  three ']],
    [0, ['Räume & 日本']],
  ])
  expect(after.categories).toEqual(before.categories)
  expect(after.selectedCategoryId).toBe(WORK)
  expect(after.recoveryCopies).toEqual([])
})

// Value: protects=a text that only the deleted account had; fails_when=it is gone after connecting, or the line of the Mac does not go; no_claim=none beyond protects.
test('the other text of an open decision goes to the recovery copies, and the line of the Mac to the account', async () => {
  // Arrange
  const mine = sentLine({ title: 'Call Ann', revision: 2 })
  const { service, file } = await createMac((workspace) => {
    workspace.completions = {
      [mine.id]: {
        ...mine,
        remote: { ...mine.remote!, title: 'Call Anna', revision: 5 },
      },
    }
    const operationId = randomUUID()
    workspace.outbox = {
      [operationId]: {
        state: 'blocked',
        failure: 'conflict',
        operation: {
          operationId,
          completionId: mine.id,
          deviceId: workspace.deviceId,
          revision: 2,
          expectedRemoteRevision: 1,
          kind: 'correctTime',
          categoryId: GENERAL,
          title: 'Call Ann',
          completedAt: mine.completedAt,
          originalCompletedAt: mine.completedAt,
          timezone: 'Asia/Tokyo',
        },
      },
    }
  })

  // Act
  await service.forgetAccount('user_deleted')
  const operations = await upload(service)

  // Assert
  expect(operations.map(({ title, kind }) => [title, kind])).toEqual([
    ['Call Ann', 'create'],
  ])
  expect(
    (await file.read()).recoveryCopies.map(({ text, categoryId }) => [
      text,
      categoryId,
    ]),
  ).toEqual([['Call Anna', GENERAL]])
})

// Value: protects=writing in a category that the deleted account had removed; fails_when=its note is gone, or one of its lines waits for ever; no_claim=none beyond protects.
test('a category that was deleted in CoreLive Dashboard keeps its note, and its lines go where the category went', async () => {
  // Arrange
  const sent = sentLine({ title: 'Sent before', categoryId: WORK })
  const unsent = line({ title: 'Finished offline', categoryId: WORK })
  const { service, file } = await createMac((workspace, archive) => {
    workspace.completions = { [sent.id]: sent }
    archive.completions = { [unsent.id]: unsent }
    workspace.categories[1]!.removed = true
    delete workspace.binding!.serverCategoryIds[WORK]
    delete workspace.binding!.base[WORK]
    workspace.binding!.deletionReceipts = { [WORK]: HOME }
  })

  // Act
  await service.forgetAccount('user_deleted')
  const operations = await upload(service)

  // Assert
  expect(
    operations.map(({ title, categoryId }) => [title, categoryId]).sort(),
  ).toEqual([
    ['Finished offline', 73],
    ['Sent before', 73],
  ])
  const { drafts, categories } = await file.read()
  expect(drafts[WORK]?.rows.map(({ text }) => text)).toEqual(['Räume & 日本'])
  expect(categories.find(({ id }) => id === WORK)?.removed).toBe(true)
})

// Value: protects=the choice of the person who moved the note of such a category; fails_when=an old line goes where the deleted account wanted it; no_claim=none beyond protects.
test('a line that never went anywhere follows its note, when the person moved that after the deletion', async () => {
  // Arrange: the account moved Work into Home, and the person then moved the note into General
  const unsent = line({ title: 'Finished offline', categoryId: WORK })
  const { service } = await createMac((workspace, archive) => {
    archive.completions = { [unsent.id]: unsent }
    workspace.categories = workspace.categories.filter(({ id }) => id !== WORK)
    delete workspace.drafts[WORK]
    delete workspace.binding!.serverCategoryIds[WORK]
    delete workspace.binding!.base[WORK]
    workspace.binding!.deletionReceipts = { [WORK]: HOME }
    workspace.categoryMoves = { [WORK]: GENERAL }
  })

  // Act
  await service.forgetAccount('user_deleted')
  const operations = await upload(service)

  // Assert
  expect(
    operations.map(({ title, categoryId }) => [title, categoryId]),
  ).toEqual([['Finished offline', 71]])
})

// Value: protects=the lines after a crash between the two writes; fails_when=the second press refuses, loses a line or sends one twice; no_claim=a crash inside one write, which AtomicWorkspaceFile covers.
test('a crash after the first write is repaired by the next press', async () => {
  // Arrange
  const hot = sentLine({ title: 'In the workspace' })
  const oldId = randomUUID()
  const { service, file, reopen } = await createMac((workspace, settled) => {
    workspace.completions = { [hot.id]: hot }
    settled.retiredCompletions = {
      [oldId]: shortened({ title: 'In the archive' }),
    }
  })
  const update = file.update.bind(file)
  file.update = async (change, options) =>
    update((current) => {
      const next = change(current)
      // The disk is full at the first change of the workspace.
      if (next !== current) throw new Error('ENOSPC')
      return next
    }, options)

  // Act
  const first = await service
    .forgetAccount('user_deleted')
    .catch((error: Error) => error)
  const between = await file.read()
  // CoreLive starts again and reads both files from the disk.
  const restarted = reopen()
  await restarted.forgetAccount('user_deleted')
  const operations = await upload(restarted)

  // Assert
  expect(first).toBeInstanceOf(Error)
  expect(between.binding?.accountId).toBe('user_deleted')
  expect(operations.map(({ title }) => title).sort()).toEqual([
    'In the archive',
    'In the workspace',
  ])
})

// Value: protects=an account that was not deleted, and a second press; fails_when=another account is forgotten, or a second call changes something; no_claim=who may call it, which the controller decides.
test('only the named account is forgotten, and a second call changes nothing', async () => {
  // Arrange
  const sent = sentLine({ title: 'Sent' })
  const { service, file } = await createMac((workspace) => {
    workspace.completions = { [sent.id]: sent }
  })

  // Act
  const wrong = await service
    .forgetAccount('user_somebody_else')
    .catch((error: Error) => error)
  const untouched = await file.read()
  await service.forgetAccount('user_deleted')
  const after = await file.read()
  await service.forgetAccount('user_deleted')
  const late = await (async () => {
    await upload(service)
    return service.forgetAccount('user_deleted')
  })().catch((error: Error) => error)

  // Assert
  expect(wrong).toMatchObject({ reason: 'command-conflict' })
  expect(untouched.binding?.accountId).toBe('user_deleted')
  expect(after.binding).toBeNull()
  expect(late).toMatchObject({ reason: 'command-conflict' })
  expect((await file.read()).binding?.accountId).toBe('user_new')
})

// Value: protects=Undo of an old line after the change; fails_when=the new account is asked to change a line that it never had, or keeps a line that was undone; no_claim=none beyond protects.
test('Undo works on an old line before and after it went to the new account', async () => {
  // Arrange
  const undoneBefore = randomUUID()
  const undoneAfter = randomUUID()
  const { service } = await createMac((_workspace, archive) => {
    archive.retiredCompletions = {
      [undoneBefore]: shortened({ title: 'Undone before' }),
      [undoneAfter]: shortened({ title: 'Undone after' }),
    }
  })
  const undo = async (completionId: string) =>
    service.execute({ type: 'undo', commandId: randomUUID(), completionId })
  await service.forgetAccount('user_deleted')

  // Act
  await undo(undoneBefore)
  const first = await upload(service)
  await undo(undoneAfter)
  const second = await upload(service)

  // Assert
  expect(first.map(({ title, kind }) => [title, kind])).toEqual([
    ['Undone after', 'create'],
  ])
  expect(second.map(({ title, kind }) => [title, kind])).toEqual([
    ['Undone after', 'cancel'],
  ])
})

// Value: protects=a line that the new account confirms while the Mac puts old lines away; fails_when=it goes a second time, which the account refuses and the person has to decide about; no_claim=none beyond protects.
test('a line that is confirmed during the roll into the archive is not sent again', async () => {
  // Arrange
  const old = sentLine({ title: 'Old' })
  const { service, archive } = await createMac((workspace) => {
    workspace.completions = { [old.id]: old }
  })
  await service.forgetAccount('user_deleted')
  const store = archive.updateOrInitialize.bind(archive)
  const sent: CompletionSyncOperation[] = []
  archive.updateOrInitialize = async (empty, change) => {
    const stored = await store(empty, change)
    // The upload runs between the two writes of the roll.
    sent.push(...(await upload(service)))
    return stored
  }

  // Act
  await service.archiveSettled()
  sent.push(...(await upload(service)))

  // Assert
  expect(sent.map(({ title, kind }) => [title, kind])).toEqual([
    ['Old', 'create'],
  ])
})

// Value: protects=the list of recovery copies; fails_when=a text that Undo has already put there comes twice; no_claim=none beyond protects.
test('the other text of a decision that Undo has settled is not kept twice', async () => {
  // Arrange: the conflict is over, and only the old copy of the account still has the other title
  const undone = sentLine({
    title: 'Call Ann',
    revision: 6,
    cancelled: true,
    restored: true,
  })
  const { service, file } = await createMac((workspace) => {
    workspace.completions = {
      [undone.id]: {
        ...undone,
        remote: {
          ...undone.remote!,
          title: 'Call Anna',
          revision: 5,
          cancelled: false,
        },
      },
    }
    workspace.recoveryCopies = [
      {
        id: randomUUID(),
        categoryId: GENERAL,
        text: 'Call Anna',
        reason: 'Conflict alternative',
        createdAt: now,
      },
    ]
  })

  // Act
  await service.forgetAccount('user_deleted')

  // Assert
  expect((await file.read()).recoveryCopies.map(({ text }) => text)).toEqual([
    'Call Anna',
  ])
})

// Value: protects=older lines whose file is lost while its recovery copy is still there; fails_when=the Mac goes to the new account without them, and nobody knows; no_claim=how the file comes back.
test('the account is not forgotten while the archive is missing and its recovery copy is not', async () => {
  // Arrange
  const { service, file, archive } = await createMac((_workspace, settled) => {
    settled.retiredCompletions = {
      [randomUUID()]: shortened({ title: 'Old' }),
    }
  })
  await rename(archive.path, archive.recoveryPath)

  // Act
  const refusal = await service
    .forgetAccount('user_deleted')
    .catch((error: Error) => error)

  // Assert
  expect(refusal).toMatchObject({ reason: 'exists' })
  expect((await file.read()).binding?.accountId).toBe('user_deleted')
})

// Value: protects=a line that the Mac puts away while it forgets the account; fails_when=it slips past both writes and never reaches the new account; no_claim=none beyond protects.
test('a roll into the archive that starts between the two writes keeps no line from the new account', async () => {
  // Arrange
  const hot = sentLine({ title: 'In the workspace' })
  const old = sentLine({ title: 'In the archive' })
  const { service, archive } = await createMac((workspace, settled) => {
    workspace.completions = { [hot.id]: hot }
    settled.completions = { [old.id]: old }
  })
  const store = archive.updateOrInitialize.bind(archive)
  let roll: Promise<number> | undefined
  archive.updateOrInitialize = async (empty, change) => {
    const stored = await store(empty, change)
    if (!roll) {
      roll = service.archiveSettled()
      // Long enough for a roll that does not wait.
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return stored
  }

  // Act
  await service.forgetAccount('user_deleted')
  await roll
  const operations = await upload(service)

  // Assert
  expect(operations.map(({ title }) => title).sort()).toEqual([
    'In the archive',
    'In the workspace',
  ])
})

// Value: protects=connecting after a deletion that came in the middle of a category change; fails_when=the unanswered change keeps the new account out for ever; no_claim=none beyond protects.
test('a category change that nobody confirmed does not keep the new account out', async () => {
  // Arrange
  const { service } = await createMac((workspace) => {
    const operationId = randomUUID()
    workspace.categoryOutbox = {
      [operationId]: {
        operation: {
          operationId,
          type: 'rename',
          localId: WORK,
          name: 'Work',
          expected: { name: 'Old' },
        },
        state: 'sent',
        receiptQueries: 0,
        frozenRevisions: [],
      },
    }
  })

  // Act
  await service.forgetAccount('user_deleted')
  await upload(service)

  // Assert
  expect((await service.file.read()).binding?.accountId).toBe('user_new')
})

// Value: protects=lines of a category that the first format of the files lost; fails_when=they wait for ever, because no account gets such a category; no_claim=none beyond protects.
test('a line of a lost category goes to the default one', async () => {
  // Arrange
  const sent = sentLine({ title: 'From before', categoryId: WORK })
  const { service } = await createMac((workspace) => {
    workspace.completions = { [sent.id]: sent }
    workspace.categories[1]!.historical = true
    delete workspace.binding!.serverCategoryIds[WORK]
    delete workspace.binding!.base[WORK]
  })

  // Act
  await service.forgetAccount('user_deleted')
  const operations = await upload(service)

  // Assert
  expect(
    operations.map(({ title, categoryId }) => [title, categoryId]),
  ).toEqual([['From before', 71]])
})

// Value: protects=the number of today and the category of a line without words; fails_when=today still counts from the deleted account, or Your year names a category that is gone; no_claim=none beyond protects.
test('nothing on the Mac counts or sorts by the deleted account any more', async () => {
  // Arrange
  const wordless = randomUUID()
  const { service, file, archive } = await createMac((workspace, settled) => {
    workspace.checkpoint = {
      day: '2027-01-01',
      timezone: 'Asia/Tokyo',
      total: 12,
      fetchedAt: now,
      identities: {},
    }
    settled.retiredCompletions = {
      [wordless]: shortened({
        title: undefined,
        rawText: undefined,
        categoryId: WORK,
      }),
    }
    workspace.categories[1]!.removed = true
    workspace.binding!.deletionReceipts = { [WORK]: HOME }
  })

  // Act
  await service.forgetAccount('user_deleted')

  // Assert
  const state = await file.read()
  expect(workspaceToday(state, now, 'Asia/Tokyo')).toMatchObject({
    total: 0,
    scope: 'device',
  })
  expect(
    finishedDay(state, await archive.read(), {
      day: '2026-12-22',
      timezone: 'Asia/Tokyo',
      offset: 0,
      limit: 10,
    }).lines.map(({ id, title, categoryId }) => [id, title, categoryId]),
  ).toEqual([[wordless, null, HOME]])
})
