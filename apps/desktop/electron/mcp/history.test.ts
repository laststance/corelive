import { createHash } from 'node:crypto'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  historyMember,
  type AccountHistoryRow,
  type CompletionRange,
  type HistoryFrame,
} from '@corelive/desktop-contract/completion-history'
import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  WorkspaceArchiveSchema,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { expect, onTestFinished, test, vi } from 'vitest'

import { AtomicWorkspaceFile } from '../offline/AtomicWorkspaceFile'
import {
  createMcpAccountClient,
  type McpAccountClient,
} from '../offline/createSyncTransport'
import {
  buildDeviceWorkspace,
  categoryUuid,
} from '../offline/deviceWorkspaceFixture'
import { WorkspaceWorkerClient } from '../offline/WorkspaceWorkerClient'

import { createCompletionHistory } from './history'
import type { McpAccountWork } from './historyAuthority'
import { deviceCompletionHistory, type DeviceHistory } from './historyDevice'
import { readAccountFrames } from './historyStream'

const day = '2026-05-12'
const at = new Date(day + 'T12:00:00').getTime()
const categoryId = categoryUuid(1)
const uuid = (n: number) =>
  `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const range = { from: at - 36e5, before: at + 36e5 }
const accountId = 'qa-account'

function remoteRow(
  id: number,
  linked: string | null,
  title: string,
): AccountHistoryRow {
  return {
    source: 'completed',
    id,
    title,
    completedAt: at + id,
    completionId: linked,
    categoryId: 1,
    parentCategoryId: null,
    categoryPath: 'Work',
  }
}

function framesFor(rows: AccountHistoryRow[]): HistoryFrame[] {
  const memberHash = createHash('sha256')
  for (const row of rows) memberHash.update(historyMember(row))
  return [
    ...(rows.length
      ? [{ type: 'rows' as const, offset: 0, entries: rows }]
      : []),
    {
      type: 'end',
      total: rows.length,
      accountId,
      membership: memberHash.digest('hex'),
    },
  ]
}

function historyFixture(
  device: (range: CompletionRange) => Promise<DeviceHistory>,
  frames: () => HistoryFrame[],
) {
  const abort = new AbortController()
  const binding = { accountId, epoch: 1, generation: 1, signal: abort.signal }
  const getBinding = vi.fn(() => binding as typeof binding | null)
  const extra = createMcpAccountClient('http://127.0.0.1', 'unused')
  const historyRange = vi.fn(async () =>
    (async function* () {
      yield* frames()
    })(),
  )
  const client: McpAccountClient = {
    dashboardAppearance: extra.dashboardAppearance,
    home: extra.home,
    skillTree: extra.skillTree,
    completed: {
      dayDetail: extra.completed.dayDetail,
      heatmap: extra.completed.heatmap,
      historyRange,
    },
  }
  const history = createCompletionHistory({
    controller: {
      mcpAccountBinding: getBinding,
      mcpDeviceHistory: device,
      withMcpAccount: async <T>(work: McpAccountWork<T>) =>
        work(client, abort.signal),
    },
  })
  return { history, abort, getBinding, historyRange }
}

const emptyDevice: DeviceHistory = {
  boundAccountId: accountId,
  categories: [{ id: categoryId, parentId: null, path: 'Work', serverId: 1 }],
  rows: [],
  suppressedIds: [],
}

test('moving settled history changes its filter before sync and uses the account category after confirmation', async () => {
  // Arrange
  const directory = await mkdtemp(join(tmpdir(), 'corelive-history-move-'))
  const state = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['Inbox', 'Source', 'Destination'],
  })
  const from = categoryUuid(2)
  const to = categoryUuid(3)
  const retiredId = uuid(50)
  const archivedId = uuid(51)
  state.retiredCompletions[retiredId] = {
    completedAt: at,
    originalCompletedAt: at,
    originalCategoryId: from,
    timezone: 'UTC',
    cancelled: false,
    revision: 1,
    remoteRevision: 1,
  }
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  await file.initialize(state)
  await new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_ARCHIVE_FILE_NAME,
    parse: WorkspaceArchiveSchema.parse,
  }).initialize({
    version: 1,
    ownerId: 'device',
    completions: {
      [archivedId]: {
        id: archivedId,
        originalCategoryId: from,
        categoryId: from,
        title: 'Older device title',
        rawText: 'Older device title',
        lineId: uuid(52),
        lineIndex: 0,
        completedAt: at,
        originalCompletedAt: at,
        timezone: 'UTC',
        revision: 1,
        undoUntil: at,
        cancelled: false,
        restored: false,
        clearAfter: null,
        cleared: false,
        remote: {
          completionId: archivedId,
          revision: 1,
          cancelled: false,
          categoryId: from,
          title: 'Older device title',
          completedAt: at,
        },
      },
    },
    retiredCompletions: {},
  })
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: DEVICE_OWNER_ID,
    script: new URL('../offline/workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  onTestFinished(async () => {
    await worker.close()
    await rm(directory, { recursive: true })
  })
  let accountCategory = 2
  const { history } = historyFixture(
    async (period) => worker.call('mcpCompletionHistory', period),
    () =>
      framesFor(
        [
          remoteRow(51, archivedId, 'Current archive title'),
          remoteRow(50, retiredId, 'Current retired title'),
        ].map((row) => ({
          ...row,
          categoryId: accountCategory,
          categoryPath: accountCategory === 2 ? 'Source' : 'Inbox',
        })),
      ),
  )

  // Act
  await worker.call('command', {
    type: 'categoryDelete',
    commandId: uuid(53),
    categoryId: from,
    destinationId: to,
  })
  const moved = await history.list('agent', {
    startDate: day,
    endDate: day,
    categoryId: to,
  })
  await worker.call('reconcile', {
    accountId,
    displayEmail: null,
    categories: [
      {
        id: 1,
        name: 'Inbox',
        color: 'blue',
        isDefault: true,
        parentId: null,
        removed: false,
      },
      {
        id: 3,
        name: 'Destination',
        color: 'blue',
        isDefault: false,
        parentId: null,
        removed: false,
      },
    ],
    deletions: [{ sourceId: 2, destinationId: 3 }],
  })
  accountCategory = 1
  const synced = await history.list('agent', { startDate: day, endDate: day })

  // Assert
  expect(moved).toMatchObject({
    total: 2,
    entries: [
      {
        title: 'Current archive title',
        categoryId: to,
        categoryPath: 'Destination',
        completedAt: new Date(at + 51).toISOString(),
      },
      {
        title: 'Current retired title',
        categoryId: to,
        categoryPath: 'Destination',
      },
    ],
  })
  expect(synced).toMatchObject({
    total: 2,
    entries: [{ categoryPath: 'Inbox' }, { categoryPath: 'Inbox' }],
  })
})

// Value: protects=the category an agent sees for a task that was moved and then synced; fails_when=the history shows the one it was finished in; no_claim=the account's own rows.
test('the history of a settled task shows the category it was moved to', async () => {
  // Arrange
  const directory = await mkdtemp(join(tmpdir(), 'corelive-mcp-moved-'))
  onTestFinished(async () => rm(directory, { recursive: true, force: true }))
  const state = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['Inbox', 'Work'],
  })
  state.retiredCompletions[uuid(1)] = {
    completedAt: at,
    originalCompletedAt: at,
    originalCategoryId: categoryUuid(1),
    categoryId: categoryUuid(2),
    timezone: 'UTC',
    cancelled: false,
    revision: 2,
    remoteRevision: 2,
    title: 'Send the invoice',
  }
  await new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  }).initialize(state)
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: DEVICE_OWNER_ID,
    script: new URL('../offline/workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  onTestFinished(async () => worker.close())

  // Act
  const history = await worker.call('mcpCompletionHistory', {
    from: at - 36e5,
    before: at + 36e5,
  })

  // Assert
  expect(history.rows).toMatchObject([
    {
      id: '70000000-0000-4000-8000-000000000001',
      categoryId: '00000000-0000-4000-8000-000000000002',
    },
  ])
})

test('archived titleless completions retain their place, equal titles remain separate and only verified account identities merge', async () => {
  // Arrange
  const directory = await mkdtemp(join(tmpdir(), 'corelive-mcp-history-'))
  onTestFinished(async () => rm(directory, { recursive: true, force: true }))
  const state = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['Work'],
  })
  const retired = {
    completedAt: at,
    originalCompletedAt: at,
    originalCategoryId: categoryId,
    timezone: 'UTC',
    cancelled: false,
    revision: 1,
    remoteRevision: 1,
  }
  state.retiredCompletions[uuid(1)] = {
    ...retired,
    completedAt: at + 1,
    title: '100%_done',
  }
  state.retiredCompletions[uuid(2)] = {
    ...retired,
    completedAt: at + 2,
    title: '100%_done',
  }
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
  await file.initialize(state)
  await archive.initialize({
    version: 1,
    ownerId: 'device',
    completions: {},
    retiredCompletions: {
      [uuid(2)]: { ...retired, title: 'stale duplicate' },
      [uuid(3)]: { ...retired, completedAt: at + 3 },
      [uuid(4)]: { ...retired, cancelled: true },
    },
  })
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: DEVICE_OWNER_ID,
    script: new URL('../offline/workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  const device = async () =>
    worker.call('mcpCompletionHistory', { from: at - 36e5, before: at + 36e5 })
  const { history, getBinding } = historyFixture(device, () =>
    framesFor([
      remoteRow(13, uuid(3), 'Recovered name'),
      remoteRow(11, uuid(1), '100%_done'),
      remoteRow(18, null, '100%_done'),
    ]),
  )
  try {
    // Act
    getBinding.mockReturnValueOnce(null)
    const offline = await history.list('first', {
      startDate: day,
      endDate: day,
      pageSize: 2,
    })
    const finalPage = await history.list('first', {
      cursor: offline.nextCursor!,
    })
    getBinding.mockReturnValueOnce(null)
    const literal = await history.list('first', {
      startDate: day,
      endDate: day,
      search: '%_',
    })
    const connected = await history.list('first', {
      startDate: day,
      endDate: day,
    })

    // Assert
    expect(offline).toMatchObject({
      scope: 'device',
      scopeReason: 'not-connected',
      total: 3,
    })
    expect(offline.entries.map((row) => row.completionId)).toEqual([
      uuid(3),
      uuid(2),
    ])
    expect(offline.entries[0]).toMatchObject({
      title: null,
      titleStatus: 'unavailable-on-this-mac',
      completedAt: new Date(at + 3).toISOString(),
    })
    expect(finalPage.entries.map((row) => row.completionId)).toEqual([uuid(1)])
    expect(literal).toMatchObject({ total: 2, unverifiedFilterCount: 1 })
    expect(connected).toMatchObject({ scope: 'device-and-account', total: 4 })
    expect(
      connected.entries.filter((row) => row.title === '100%_done'),
    ).toHaveLength(3)
    expect(
      connected.entries.filter((row) => row.completionId === uuid(3)),
    ).toMatchObject([{ title: 'Recovered name', source: 'device-and-account' }])
    // A surviving recovery copy proves this archive existed. Reporting only hot history would undercount.
    await copyFile(archive.path, archive.recoveryPath)
    await rm(archive.path)
    await expect(
      history.list('first', { startDate: day, endDate: day }),
    ).rejects.toMatchObject({ code: 'device-history-unavailable' })
  } finally {
    await worker.close()
  }
})

test('each helper finishes its original snapshot, a fresh read sees later rows, and revoked or disconnected cursors never disclose retained work', async () => {
  // Arrange
  const rows = [
    remoteRow(1, null, 'one'),
    remoteRow(2, null, 'two'),
    remoteRow(3, null, 'three'),
  ]
  const { history, abort, historyRange } = historyFixture(
    async () => emptyDevice,
    () => framesFor(rows.map((row) => ({ ...row }))),
  )
  const input = { startDate: day, endDate: day, pageSize: 2 }
  const first = await history.list('a', input)
  const another = await history.list('b', input)

  // Act
  rows.push(remoteRow(4, null, 'four'))
  rows[0]!.title = 'renamed'
  await expect(
    history.list('b', { cursor: first.nextCursor! }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
  const continued = await history.list('a', { cursor: first.nextCursor! })
  expect(historyRange).toHaveBeenCalledTimes(2)
  const fresh = await history.list('a', input)
  history.closeSession('a')
  await expect(
    history.list('a', { cursor: fresh.nextCursor! }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
  abort.abort()

  // Assert
  expect(continued).toMatchObject({
    total: 3,
    entries: [{ title: 'one' }],
    nextCursor: null,
  })
  expect(fresh).toMatchObject({
    total: 4,
    entries: [{ title: 'four' }, { title: 'three' }],
  })
  await expect(
    history.list('b', { cursor: another.nextCursor! }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
})

test('an IDE finishes its multi-page history read after a newer request evicts its abandoned cursor', async () => {
  // Arrange
  const rows = [5, 17, 11, 33, 9, 1, 19].map((id) =>
    remoteRow(id, null, 'Completed work'),
  )
  const { history, historyRange } = historyFixture(
    async () => emptyDevice,
    () => framesFor(rows),
  )
  const firstPage = { startDate: day, endDate: day, pageSize: 1 }
  const longRead = await history.list('ide', firstPage)
  const abandoned = await history.list('ide', firstPage)

  // Act
  const secondPage = await history.list('ide', {
    cursor: longRead.nextCursor!,
    pageSize: 1,
  })
  await history.list('ide', firstPage)
  await expect(
    history.list('ide', { cursor: abandoned.nextCursor! }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
  const received = [...longRead.entries, ...secondPage.entries]
  let cursor = secondPage.nextCursor
  while (cursor) {
    const next = await history.list('ide', { cursor, pageSize: 2 })
    received.push(...next.entries)
    cursor = next.nextCursor
  }

  // Assert
  expect(received.map((row) => row.accountRow?.id)).toEqual([
    33, 19, 17, 11, 9, 5, 1,
  ])
  expect(historyRange).toHaveBeenCalledTimes(3)
})

test('the app evicts the least recently used history across helpers only when a new continuation needs a slot', async () => {
  // Arrange
  const rows = [
    remoteRow(1, null, 'one'),
    remoteRow(2, null, 'two'),
    remoteRow(3, null, 'three'),
  ]
  const { history } = historyFixture(
    async () => emptyDevice,
    () => framesFor(rows),
  )
  const firstPage = { startDate: day, endDate: day, pageSize: 1 }
  const cursors: string[] = []
  for (let index = 0; index < 8; index++) {
    const read = await history.list(`helper-${index}`, firstPage)
    cursors.push(read.nextCursor!)
  }

  // Act
  const singlePage = await history.list('one-page', {
    ...firstPage,
    pageSize: 3,
  })
  const recentlyRead = await history.list('helper-0', { cursor: cursors[0] })
  await history.list('new-helper', firstPage)
  history.closeSession('helper-7')
  await history.list('replacement', firstPage)

  // Assert
  expect(singlePage.nextCursor).toBeNull()
  await expect(
    history.list('helper-1', { cursor: cursors[1] }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
  await expect(
    history.list('helper-7', { cursor: cursors[7] }),
  ).rejects.toMatchObject({ code: 'history-cursor-unavailable' })
  expect(
    await history.list('helper-0', { cursor: recentlyRead.nextCursor! }),
  ).toMatchObject({ entries: [{ title: 'one' }], nextCursor: null })
  expect(await history.list('helper-2', { cursor: cursors[2] })).toMatchObject({
    entries: [{ title: 'two' }],
  })
})

test('a missing terminal record or mismatched membership discards every remote row and reports the verified device scope', async () => {
  // Arrange
  const row = remoteRow(1, null, 'remote only')
  const device: DeviceHistory = {
    ...emptyDevice,
    rows: [
      {
        id: uuid(1),
        title: 'saved here',
        completedAt: at,
        categoryId,
        boundIdentity: true,
        pending: true,
        categoryMovePending: false,
      },
    ],
  }
  const truncated = historyFixture(
    async () => device,
    () => [{ type: 'rows', offset: 0, entries: [row] }],
  )
  const wrong = historyFixture(
    async () => device,
    () => [
      ...framesFor([row]).slice(0, 1),
      { type: 'end', accountId, total: 1, membership: '0'.repeat(64) },
    ],
  )
  const broken = historyFixture(
    async () => {
      throw Error('unreadable archive')
    },
    () => framesFor([row]),
  )

  // Act
  const result = await truncated.history.list('a', {
    startDate: day,
    endDate: day,
  })
  const mismatch = await wrong.history.list('a', {
    startDate: day,
    endDate: day,
  })

  // Assert
  for (const page of [result, mismatch]) {
    expect(page).toMatchObject({
      scope: 'device',
      scopeReason: 'account-unavailable',
      total: 1,
      entries: [{ title: 'saved here' }],
    })
  }
  await expect(broken.history.list('a', {})).rejects.toMatchObject({
    code: 'device-history-unavailable',
  })
  expect(broken.historyRange).not.toHaveBeenCalled()
})

test('out-of-range rows and two visible rows claiming the same synced completion cannot produce a verified account page', async () => {
  // Arrange
  const first = remoteRow(1, uuid(1), 'one')
  const repeat = remoteRow(2, uuid(1), 'another')
  const outside = { ...first, completedAt: range.before }
  async function* frames(rows: AccountHistoryRow[]) {
    yield* framesFor(rows)
  }

  // Act and Assert
  await expect(
    readAccountFrames(frames([first, repeat]), accountId, range),
  ).rejects.toThrow('invalid-history-member')
  await expect(
    readAccountFrames(frames([outside]), accountId, range),
  ).rejects.toThrow('invalid-history-member')
})

test.each([
  {
    zone: 'America/New_York',
    date: '2026-03-08',
    from: '2026-03-08T05:00:00Z',
    before: '2026-03-09T04:00:00Z',
  },
  {
    zone: 'America/Sao_Paulo',
    date: '2018-11-04',
    from: '2018-11-04T03:00:00Z',
    before: '2018-11-05T02:00:00Z',
  },
])(
  'history ends at the start of the next Mac day when clocks advance in $zone on $date',
  async ({ zone, date, from, before }) => {
    // Arrange
    const previous = process.env.TZ
    process.env.TZ = zone
    const device = vi.fn(async (_range: CompletionRange) => emptyDevice)
    const { history, getBinding } = historyFixture(device, () => framesFor([]))
    getBinding.mockReturnValue(null)
    try {
      // Act
      const result = await history.list('local', {
        startDate: date,
        endDate: date,
      })

      // Assert
      expect(result.timezone).toBe(zone)
      expect(device).toHaveBeenCalledWith({
        from: Date.parse(from),
        before: Date.parse(before),
      })
    } finally {
      if (previous === undefined) delete process.env.TZ
      else process.env.TZ = previous
    }
  },
)

test('category filters include child categories and distinguish unknowable legacy matches from known misses', async () => {
  // Arrange
  const child = categoryUuid(2)
  const childCategory = {
    id: child,
    parentId: categoryId,
    path: 'Work / Notes',
    serverId: 2,
  }
  const device: DeviceHistory = {
    ...emptyDevice,
    categories: [...emptyDevice.categories, childCategory],
    rows: [
      {
        id: uuid(20),
        title: null,
        completedAt: at,
        categoryId: null,
        boundIdentity: false,
        pending: false,
        categoryMovePending: false,
      },
      {
        id: uuid(21),
        title: 'Unrelated',
        completedAt: at,
        categoryId: null,
        boundIdentity: false,
        pending: false,
        categoryMovePending: false,
      },
    ],
  }
  const rows = [
    {
      ...remoteRow(15, null, 'Σ at 50%_'),
      categoryId: 2,
      parentCategoryId: 1,
      categoryPath: 'Work / Notes',
    },
  ]
  const { history } = historyFixture(
    async () => device,
    () => framesFor(rows),
  )

  // Act
  const parent = await history.list('a', {
    startDate: day,
    endDate: day,
    categoryId,
    search: 'ς AT 50%_',
  })
  const direct = await history.list('a', {
    startDate: day,
    endDate: day,
    categoryId,
    includeSubcategories: false,
  })

  // Assert
  expect(parent).toMatchObject({
    total: 1,
    unverifiedFilterCount: 1,
    entries: [{ categoryId: child, categoryPath: 'Work / Notes' }],
  })
  expect(direct).toMatchObject({
    total: 0,
    unverifiedFilterCount: 2,
    entries: [],
  })
  await expect(
    history.list('a', { startDate: day, endDate: day, categoryId: uuid(90) }),
  ).rejects.toMatchObject({ code: 'category-unavailable' })
})

test('disconnecting during a device read prevents any account transfer or retained continuation', async () => {
  // Arrange
  let finish!: (value: DeviceHistory) => void
  const waiting = new Promise<DeviceHistory>((resolve) => {
    finish = resolve
  })
  const { history, historyRange } = historyFixture(
    async () => waiting,
    () => framesFor([remoteRow(1, null, 'Account row')]),
  )

  // Act
  const request = history.list('helper', {
    startDate: day,
    endDate: day,
    pageSize: 1,
  })
  history.closeSession('helper')
  finish(emptyDevice)

  // Assert
  await expect(request).rejects.toMatchObject({ code: 'session-closed' })
  expect(historyRange).not.toHaveBeenCalled()
})

test('only downgrade markers with recorded ownership can recover a missing title from the connected account', async () => {
  // Arrange
  const workspace = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['Work'],
  })
  const marker = {
    completedAt: at,
    cancelled: false,
    originalCategoryId: categoryId,
  }
  workspace.migration.dashboardOnly = {
    [uuid(40)]: marker,
    [uuid(41)]: {
      ...marker,
      sourceAccountId: 'previous-owner',
      categoryVerified: false,
    },
    [uuid(42)]: {
      ...marker,
      sourceAccountId: accountId,
      categoryVerified: true,
    },
  }
  const { history } = historyFixture(
    async (period) => deviceCompletionHistory(workspace, null, period),
    () =>
      framesFor([
        remoteRow(40, uuid(40), 'First account row'),
        remoteRow(41, uuid(41), 'Other account row'),
        remoteRow(42, uuid(42), 'Recovered title'),
      ]),
  )

  // Act
  const result = await history.list('helper', { startDate: day, endDate: day })

  // Assert
  expect(result.total).toBe(5)
  expect(
    result.entries.filter((entry) => entry.source === 'device'),
  ).toMatchObject([
    { completionId: uuid(40), title: null, categoryId: null },
    { completionId: uuid(41), title: null, categoryId: null },
  ])
  expect(
    result.entries.filter((entry) => entry.source === 'device-and-account'),
  ).toMatchObject([
    { completionId: uuid(42), title: 'Recovered title', categoryId },
  ])
})

// Value: protects=the category an agent reads for a task that another Mac moved; fails_when=this Mac's older place hides the dashboard's; no_claim=the merge of both lists.
test('a task whose category the dashboard deleted is not a move that waits here', () => {
  // Arrange \u2014 the dashboard deleted "Work" into "General"; the writer moved its note into "Garden".
  const workspace = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['General', 'Work', 'Garden'],
  })
  workspace.binding!.deletionReceipts = { [categoryUuid(2)]: categoryUuid(1) }
  workspace.categoryMoves = { [categoryUuid(2)]: categoryUuid(3) }
  workspace.retiredCompletions = {
    [uuid(50)]: {
      completedAt: at,
      originalCompletedAt: at,
      originalCategoryId: categoryUuid(2),
      categoryId: categoryUuid(2),
      timezone: 'UTC',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title: 'Send the invoice',
      rawText: 'Send the invoice',
    },
  }

  // Act
  const { rows } = deviceCompletionHistory(workspace, null, {
    from: at - 1,
    before: at + 1,
  })

  // Assert
  expect(rows).toMatchObject([
    { categoryId: categoryUuid(1), categoryMovePending: false },
  ])
})

test('a task the dashboard moved, and this Mac moved on, waits for that second move', () => {
  // Arrange — the dashboard deleted "Work" into "Home"; this Mac deleted "Home" into "Garden" and has not synced.
  const workspace = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['General', 'Work', 'Home', 'Garden'],
  })
  workspace.binding!.deletionReceipts = { [categoryUuid(2)]: categoryUuid(3) }
  workspace.categoryMoves = {
    [categoryUuid(2)]: categoryUuid(1),
    [categoryUuid(3)]: categoryUuid(4),
  }
  workspace.retiredCompletions = {
    [uuid(51)]: {
      completedAt: at,
      originalCompletedAt: at,
      originalCategoryId: categoryUuid(2),
      categoryId: categoryUuid(2),
      timezone: 'UTC',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title: 'Send the invoice',
      rawText: 'Send the invoice',
    },
  }

  // Act
  const { rows } = deviceCompletionHistory(workspace, null, {
    from: at - 1,
    before: at + 1,
  })

  // Assert
  expect(rows).toMatchObject([
    { categoryId: categoryUuid(4), categoryMovePending: true },
  ])
})

test('a task between two categories that were deleted into each other is named by the default one', () => {
  // Arrange — this Mac deleted "Work" into "Home"; the dashboard deleted "Home" into "Work" before the sync.
  const workspace = buildDeviceWorkspace({
    boundAccountId: accountId,
    categoryNames: ['General', 'Work', 'Home'],
  })
  workspace.binding!.deletionReceipts = { [categoryUuid(3)]: categoryUuid(2) }
  workspace.categoryMoves = { [categoryUuid(2)]: categoryUuid(3) }
  workspace.retiredCompletions = {
    [uuid(52)]: {
      completedAt: at,
      originalCompletedAt: at,
      originalCategoryId: categoryUuid(2),
      categoryId: categoryUuid(2),
      timezone: 'UTC',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title: 'Send the invoice',
      rawText: 'Send the invoice',
    },
  }

  // Act
  const { rows } = deviceCompletionHistory(workspace, null, {
    from: at - 1,
    before: at + 1,
  })

  // Assert
  expect(rows).toMatchObject([{ categoryId: categoryUuid(1) }])
})
