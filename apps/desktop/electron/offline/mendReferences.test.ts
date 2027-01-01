import { randomUUID } from 'node:crypto'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { describe, expect, onTestFinished, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { workspaceView } from './workspace-worker-protocol'
import { WorkspaceService } from './WorkspaceService'
import { WorkspaceWorkerClient } from './WorkspaceWorkerClient'

const general = categoryUuid(1)
const work = categoryUuid(2)
const gone = categoryUuid(98)
const goneToo = categoryUuid(99)

/** Writes the file of a Mac and starts the real storage thread on it, as CoreLive does when it opens. */
async function openFile(workspace: OfflineWorkspace) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-mend-'))
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(workspace)
  const client = new WorkspaceWorkerClient({
    directory,
    ownerId: 'device',
    script: new URL('./workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  onTestFinished(async () => {
    await client.close()
    await rm(directory, { recursive: true })
  })
  return { client, file, directory }
}

/** Writes the files of a Mac and mends them as the storage thread does when it opens, without the thread.
 * @param later - What the last save before the end had made of the workspace.
 * @param identity - From which Mac and which save the current file is, when not from the next one.
 */
async function mend(
  workspace: OfflineWorkspace,
  later: (state: OfflineWorkspace) => OfflineWorkspace = (state) => state,
  identity: Partial<Pick<OfflineWorkspace, 'deviceId' | 'revision'>> = {},
): Promise<OfflineWorkspace> {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-mend-'))
  onTestFinished(async () => rm(directory, { recursive: true }))
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(workspace)
  await file.update((state) => ({
    ...later(state),
    revision: state.revision + 1,
    ...identity,
  }))
  await new WorkspaceService(file).mendFile()
  return file.read()
}

/** A Mac with an account, two notes, a finished line, a daily line and a category that was deleted before. */
function usedWorkspace(): OfflineWorkspace {
  const lineId = randomUUID()
  const finishedAt = Date.now() - 60_000
  const workspace = buildDeviceWorkspace({
    categoryNames: ['General', 'Work'],
    boundAccountId: 'account-a',
    notes: { 1: 'Buy tea', 2: 'Call Ada' },
  })
  return {
    ...workspace,
    selectedCategoryId: work,
    categoryMoves: { [gone]: work },
    dailyLines: { categoryId: gone, lines: ['Stretch'], lastAddedDay: null },
    completions: {
      [lineId]: {
        id: lineId,
        categoryId: work,
        originalCategoryId: work,
        title: 'Report',
        rawText: 'Report',
        lineId: randomUUID(),
        lineIndex: 0,
        completedAt: finishedAt,
        originalCompletedAt: finishedAt,
        timezone: 'Asia/Tokyo',
        revision: 1,
        undoUntil: finishedAt,
        cancelled: false,
        restored: false,
        remote: null,
        clearAfter: null,
        cleared: true,
      },
    },
  }
}

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(value)

/** Lists each place in a workspace that names something by its id, as a path. */
function findReferences(value: unknown, path: string[] = []): string[][] {
  if (isUuid(value)) return [path]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, entry]) =>
    findReferences(entry, [...path, key]),
  )
}

/** Copies a workspace with another id in one place. */
function withReference(
  workspace: OfflineWorkspace,
  path: string[],
  id: string,
): OfflineWorkspace {
  const copy = structuredClone(workspace)
  const parent = path
    .slice(0, -1)
    .reduce<Record<string, unknown>>(
      (value, key) => value[key] as Record<string, unknown>,
      copy as unknown as Record<string, unknown>,
    )
  parent[path.at(-1)!] = id
  return copy
}

describe('a file in which something is named that is not there', () => {
  test('opens General when the category that was open is gone, and keeps every note and finished line', async () => {
    // Arrange: what CoreLive 0.37.0 and older left after they had thrown a category away.
    const workspace = usedWorkspace()
    const line = Object.values(workspace.completions)[0]!
    const broken: OfflineWorkspace = {
      ...workspace,
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
      selectedCategoryId: gone,
      categoryMoves: { [goneToo]: gone, [gone]: general },
      completions: { [line.id]: { ...line, categoryId: gone } },
    }
    const { client, file } = await openFile(broken)

    // Act
    const view = await client.call('open', null)
    await client.call('command', {
      type: 'save',
      commandId: randomUUID(),
      categoryId: general,
      baseRevision: view.draft.revision,
      rows: [...view.draft.rows, { id: randomUUID(), text: 'Feed the cat' }],
    })

    // Assert
    expect(view.selectedCategoryId).toBe(general)
    expect(view.draft.rows.map((row) => row.text)).toEqual(['Buy tea'])
    const saved = await file.read()
    expect(saved.drafts[general]!.rows.map((row) => row.text)).toEqual([
      'Buy tea',
      'Feed the cat',
    ])
    expect(saved.drafts[work]).toEqual(broken.drafts[work])
    expect(saved.categories).toEqual(broken.categories)
    expect(saved.completions).toEqual({
      [line.id]: { ...line, categoryId: general },
    })
  })

  test('opens when two deleted categories name each other, and the finished line of one is in General', async () => {
    // Arrange: a category was deleted into a new one that then got its name.
    const workspace = usedWorkspace()
    const line = Object.values(workspace.completions)[0]!
    const { client, file } = await openFile({
      ...workspace,
      selectedCategoryId: goneToo,
      categoryMoves: { [goneToo]: gone, [gone]: goneToo },
      completions: { [line.id]: { ...line, categoryId: goneToo } },
    })

    // Act
    const view = await client.call('open', null)
    await client.call('command', {
      type: 'select',
      commandId: randomUUID(),
      categoryId: work,
    })

    // Assert
    expect(view.selectedCategoryId).toBe(general)
    expect((await file.read()).completions[line.id]).toEqual({
      ...line,
      categoryId: general,
    })
  })

  test('brings a lost note back with its category when the file before this one still has it', async () => {
    // Arrange: CoreLive was closed right after the category had gone away.
    const workspace = usedWorkspace()
    const { client, file } = await openFile(workspace)
    await file.update(({ drafts, ...state }) => ({
      ...state,
      revision: state.revision + 1,
      drafts: { [general]: drafts[general]! },
      categories: state.categories.filter(({ id }) => id !== work),
      // The new category went into the old one, which had gone into General before.
      selectedCategoryId: gone,
      categoryMoves: { [work]: gone, [gone]: general },
    }))

    // Act
    const view = await client.call('open', null)
    await client.call('command', {
      type: 'save',
      commandId: randomUUID(),
      categoryId: work,
      baseRevision: view.draft.revision,
      rows: [...view.draft.rows, { id: randomUUID(), text: 'Feed the cat' }],
    })

    // Assert
    expect(view.selectedCategoryId).toBe(work)
    const saved = await file.read()
    expect(saved.drafts[work]!.rows.map((row) => row.text)).toEqual([
      'Call Ada',
      'Stretch',
      'Feed the cat',
    ])
    expect(saved.categories.map(({ name }) => name)).toEqual([
      'General',
      'Work',
    ])
  })

  test('brings a lost note back also when General was open', async () => {
    // Arrange: a finished line of the lost category is what the file has to be repaired for.
    const workspace = { ...usedWorkspace(), selectedCategoryId: general }
    const { client, file } = await openFile(workspace)
    await file.update(({ drafts, ...state }) => ({
      ...state,
      revision: state.revision + 1,
      drafts: { [general]: drafts[general]! },
      categories: state.categories.filter(({ id }) => id !== work),
      categoryMoves: { [work]: gone, [gone]: general },
      completions: Object.fromEntries(
        Object.entries(state.completions).map(([id, line]) => [
          id,
          { ...line, categoryId: gone },
        ]),
      ),
    }))

    // Act
    const view = await client.call('open', null)

    // Assert
    expect(view.selectedCategoryId).toBe(general)
    const saved = await file.read()
    expect(saved.drafts[work]!.rows[0]!.text).toBe('Call Ada')
    expect(saved.completions).toEqual(workspace.completions)
  })

  test('does not go back for a note that stands in another note now', async () => {
    // Arrange
    const workspace: OfflineWorkspace = {
      ...usedWorkspace(),
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
    }
    const { client, file } = await openFile(workspace)
    await file.update(({ drafts, ...state }) => ({
      ...state,
      revision: state.revision + 1,
      drafts: {
        [general]: {
          ...drafts[general]!,
          rows: [...drafts[general]!.rows, ...drafts[work]!.rows],
        },
      },
      categories: state.categories.filter(({ id }) => id !== work),
      selectedCategoryId: gone,
      categoryMoves: { [work]: general, [gone]: general },
    }))

    // Act
    const view = await client.call('open', null)

    // Assert
    expect(view.selectedCategoryId).toBe(general)
    expect(view.draft.rows.map((row) => row.text)).toEqual([
      'Buy tea',
      'Call Ada',
    ])
  })

  test('leaves a line that the dashboard has as it is, so it goes on following the deletions there', async () => {
    // Arrange: the person kept the version of the dashboard, which names a category that is gone here.
    const workspace = usedWorkspace()
    const line = Object.values(workspace.completions)[0]!
    const synced = {
      ...line,
      categoryId: gone,
      revision: 3,
      remote: {
        completionId: line.id,
        revision: 3,
        cancelled: false,
        categoryId: gone,
        title: line.title,
        completedAt: line.completedAt,
      },
    }
    const { client, file } = await openFile({
      ...workspace,
      binding: {
        ...workspace.binding!,
        deletionReceipts: { [gone]: general },
      },
      completions: { [line.id]: synced },
    })

    // Act
    await client.call('open', null)

    // Assert
    expect((await file.read()).completions[line.id]).toEqual(synced)
  })

  test('takes a long way of deletions for what it is', async () => {
    // Arrange: 1,000 categories were deleted, each into the next one.
    const workspace = usedWorkspace()
    const passed = Array.from({ length: 1000 }, (_, index) =>
      categoryUuid(1000 + index),
    )
    const { client, file } = await openFile({
      ...workspace,
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
      categoryMoves: Object.fromEntries(
        passed.map((id, index) => [id, passed[index + 1] ?? work]),
      ),
    })

    // Act
    await client.call('open', null)
    await client.call('command', {
      type: 'select',
      commandId: randomUUID(),
      categoryId: general,
    })

    // Assert
    expect((await file.read()).categoryMoves[passed[0]!]).toBe(passed[1])
  })

  test('opens with any single reference wrong', async () => {
    // Arrange
    const workspace = usedWorkspace()
    const references = findReferences(workspace)
    const closed: string[] = []

    // Act
    for (const path of references) {
      const mended = await mend(withReference(workspace, path, goneToo))
      try {
        workspaceView(mended)
      } catch {
        closed.push(path.join('.'))
      }
    }

    // Assert
    expect(references.length).toBeGreaterThan(10)
    expect(closed).toEqual([])
  })

  test('a note that was thrown away comes back with its category, its lines and what waits for the dashboard', async () => {
    // Arrange: an older build left an entry that was never sent.
    const workspace = usedWorkspace()
    const line = Object.values(workspace.completions)[0]!
    const entryId = randomUUID()
    const withEntry: OfflineWorkspace = {
      ...workspace,
      outbox: {
        [entryId]: {
          state: 'queued',
          operation: {
            operationId: entryId,
            completionId: line.id,
            deviceId: workspace.deviceId,
            revision: 1,
            expectedRemoteRevision: 0,
            kind: 'create',
            categoryId: work,
            title: 'Report',
            completedAt: line.completedAt,
            originalCompletedAt: line.completedAt,
            timezone: 'Asia/Tokyo',
          },
        },
      },
    }

    // Act
    const mended = await mend(withEntry, ({ drafts, ...state }) => ({
      ...state,
      drafts: { [general]: drafts[general]! },
      categories: state.categories.filter(({ id }) => id !== work),
      selectedCategoryId: gone,
      categoryMoves: { [work]: gone, [gone]: general },
    }))

    // Assert
    expect(mended.selectedCategoryId).toBe(work)
    expect(mended.drafts).toEqual(workspace.drafts)
    expect(mended.completions).toEqual(workspace.completions)
    expect(mended.outbox).toEqual(withEntry.outbox)
  })

  test.for([
    ['an older save', { revision: 5 }],
    ['the file of another Mac', { deviceId: randomUUID(), revision: 1 }],
  ] as const)('does not go back to %s', async ([, later]) => {
    // Arrange
    const workspace = usedWorkspace()

    // Act
    const mended = await mend(
      workspace,
      ({ drafts, ...state }) => ({
        ...state,
        drafts: { [general]: drafts[general]! },
        categories: state.categories.filter(({ id }) => id !== work),
        selectedCategoryId: gone,
        categoryMoves: { [work]: gone, [gone]: general },
      }),
      later,
    )

    // Assert
    expect(mended.selectedCategoryId).toBe(general)
    expect(mended.categories.map(({ name }) => name)).toEqual(['General'])
  })

  test('a file that names nothing that is missing is not written', async () => {
    // Arrange
    const workspace: OfflineWorkspace = {
      ...usedWorkspace(),
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
    }

    // Act
    const mended = await mend(workspace)

    // Assert
    expect(mended).toEqual({ ...workspace, revision: 1 })
  })

  test('two deleted categories that name each other lead to General, and nothing is deleted on the dashboard', async () => {
    // Arrange
    const workspace = usedWorkspace()
    const binding = workspace.binding!

    // Act
    const mended = await mend({
      ...workspace,
      categoryMoves: { [goneToo]: gone, [gone]: goneToo },
      binding: {
        ...binding,
        serverCategoryIds: { ...binding.serverCategoryIds, [gone]: 7 },
        base: {
          ...binding.base,
          [gone]: { name: 'Travel', color: 'blue', parentLocalId: null },
        },
      },
    })

    // Assert
    expect(mended.selectedCategoryId).toBe(work)
    expect(mended.categoryMoves).toEqual({
      [goneToo]: general,
      [gone]: general,
    })
    expect(mended.binding).toEqual(binding)
  })

  test('lists a category of the dashboard again when two deletions here name each other, and deletes nothing there', async () => {
    // Arrange: a category went into a new one that then got its name. The dashboard still has it.
    const workspace = usedWorkspace()
    const binding = workspace.binding!
    const { client } = await openFile({
      ...workspace,
      selectedCategoryId: general,
      categoryMoves: { [goneToo]: gone, [gone]: goneToo },
      binding: {
        ...binding,
        serverCategoryIds: { ...binding.serverCategoryIds, [gone]: 7 },
        base: {
          ...binding.base,
          [gone]: { name: 'Travel', color: 'blue', parentLocalId: null },
        },
      },
    })
    const dashboard = (id: number, name: string, isDefault = false) => ({
      id,
      name,
      color: 'blue' as const,
      isDefault,
      parentId: null,
      removed: false,
    })

    // Act
    await client.call('open', null)
    const view = await client.call('reconcile', {
      accountId: 'account-a',
      displayEmail: null,
      categories: [
        dashboard(1, 'General', true),
        dashboard(2, 'Work'),
        dashboard(7, 'Travel'),
      ],
      deletions: [],
    })

    // Assert
    expect(view.categories.map(({ name }) => name)).toEqual([
      'General',
      'Work',
      'Travel',
    ])
    expect(await client.call('categoryPending', { limit: 16 })).toEqual({
      uncertain: [],
      sendable: [],
    })
  })

  test('notes that can be read open when the disk refuses the repair', async () => {
    // Arrange: two deletions name each other, which General does not need.
    const { client, directory } = await openFile({
      ...usedWorkspace(),
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
      selectedCategoryId: general,
      categoryMoves: { [goneToo]: gone, [gone]: goneToo },
    })
    await chmod(directory, 0o500)

    // Act
    const view = await client.call('open', null)
    await chmod(directory, 0o700)

    // Assert
    expect(view.draft.rows.map((row) => row.text)).toEqual(['Buy tea'])
  })

  test('a sound file opens also when the disk lets nobody write beside it', async () => {
    // Arrange
    const { client, directory } = await openFile(usedWorkspace())
    await chmod(directory, 0o100)

    // Act
    const view = await client.call('open', null)
    await chmod(directory, 0o700)

    // Assert
    expect(view.draft.rows.map((row) => row.text)).toEqual(['Call Ada'])
  })

  test('a file without a wrong reference is opened as it is', async () => {
    // Arrange
    const workspace: OfflineWorkspace = {
      ...usedWorkspace(),
      dailyLines: { categoryId: null, lines: [], lastAddedDay: null },
    }
    const { client, file } = await openFile(workspace)

    // Act
    const view = await client.call('open', null)

    // Assert
    expect(view.selectedCategoryId).toBe(work)
    expect(await file.read()).toEqual(workspace)
  })
})
