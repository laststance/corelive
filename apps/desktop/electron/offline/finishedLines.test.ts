import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  WorkspaceArchiveSchema,
  type OfflineCompletion,
  type RetiredCompletion,
  type WorkspaceArchive,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { describe, expect, onTestFinished, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { finishedDay, finishedYear, localDayStart } from './finishedLines'
import { WorkspaceWorkerClient } from './WorkspaceWorkerClient'

const uuid = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** A line that was finished at a moment and never left this Mac.
 * @example line(1, '2026-12-30T14:30:00Z')
 */
function line(
  n: number,
  at: string,
  overrides: Partial<OfflineCompletion> = {},
): Record<string, OfflineCompletion> {
  const completedAt = Date.parse(at)
  return {
    [uuid(n)]: {
      id: uuid(n),
      categoryId: categoryUuid(1),
      originalCategoryId: categoryUuid(1),
      title: `Line ${n}`,
      rawText: `Line ${n}`,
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
    },
  }
}

/** A line that the Dashboard has too, in the short form for older ones.
 * @example retiredLine(1, '2026-12-30T14:30:00Z', { title: 'Newer text' })
 */
function retiredLine(
  n: number,
  at: string,
  overrides: Partial<RetiredCompletion> = {},
): Record<string, RetiredCompletion> {
  const completedAt = Date.parse(at)
  return {
    [uuid(n)]: {
      completedAt,
      originalCompletedAt: completedAt,
      originalCategoryId: categoryUuid(1),
      timezone: 'Asia/Tokyo',
      cancelled: false,
      revision: 1,
      remoteRevision: 1,
      title: `Line ${n}`,
      ...overrides,
    },
  }
}

const archiveOf = (
  completions: WorkspaceArchive['completions'],
  retiredCompletions: WorkspaceArchive['retiredCompletions'] = {},
): WorkspaceArchive => ({
  version: 1,
  ownerId: DEVICE_OWNER_ID,
  completions,
  retiredCompletions,
})

// Value: protects=the border between two days, which decides the day of each line; fails_when=an offset is
// assumed, a day of 23 or 25 hours is cut, or a zone with a quarter of an hour is off; no_claim=zones before 1972.
describe('a day begins when the calendar of the Mac turns', () => {
  test.each([
    ['Asia/Tokyo', '2026-12-31', '2026-12-30T15:00:00.000Z'],
    ['UTC', '2026-12-31', '2026-12-31T00:00:00.000Z'],
    ['Asia/Kathmandu', '2026-12-31', '2026-12-30T18:15:00.000Z'],
    ['Pacific/Kiritimati', '2026-12-31', '2026-12-30T10:00:00.000Z'],
    ['Pacific/Pago_Pago', '2026-12-31', '2026-12-31T11:00:00.000Z'],
    // The clocks of New York go forward on March 8 and back on November 1.
    ['America/New_York', '2026-03-08', '2026-03-08T05:00:00.000Z'],
    ['America/New_York', '2026-03-09', '2026-03-09T04:00:00.000Z'],
    ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z'],
    ['America/New_York', '2026-11-02', '2026-11-02T05:00:00.000Z'],
    // In Chile this day has no midnight: 23:59 is followed by 01:00.
    ['America/Santiago', '2026-09-06', '2026-09-06T04:00:00.000Z'],
  ])('%s, %s', (timezone, day, start) => {
    // Act
    const moment = localDayStart(day, timezone)

    // Assert
    expect(new Date(moment).toISOString()).toBe(start)
  })
})

// Value: protects=the count of each day and the sum; fails_when=a line is missing, counted twice or on another
// day; no_claim=how the files are read, which the tests with the storage worker cover.
describe('the finished lines of a year', () => {
  test('a line from the archive and a line from the workspace both count on their day', () => {
    // Arrange
    const state = {
      ...buildDeviceWorkspace(),
      completions: line(1, '2026-12-31T03:00:00Z'),
    }
    const archive = archiveOf(
      line(2, '2026-03-04T03:00:00Z'),
      retiredLine(3, '2026-03-04T04:00:00Z'),
    )

    // Act
    const year = finishedYear(state, archive, {
      lastDay: '2026-12-31',
      timezone: 'Asia/Tokyo',
    })

    // Assert
    expect(year).toEqual({
      days: [
        { day: '2026-03-04', count: 2 },
        { day: '2026-12-31', count: 1 },
      ],
      total: 3,
    })
  })

  test('a line that both files still hold counts once, with its newer text', () => {
    // Arrange: a crash between the two steps of the archive roll leaves this.
    const state = {
      ...buildDeviceWorkspace(),
      completions: line(1, '2026-12-28T03:00:00Z', { title: 'Newer text' }),
      retiredCompletions: retiredLine(2, '2026-12-28T04:00:00Z', {
        title: 'Shorter form',
      }),
    }
    const archive = archiveOf({
      ...line(1, '2026-12-28T03:00:00Z', { title: 'Older text' }),
      ...line(2, '2026-12-28T04:00:00Z', { title: 'Older form' }),
    })

    // Act
    const day = finishedDay(state, archive, {
      day: '2026-12-28',
      timezone: 'Asia/Tokyo',
      offset: 0,
      limit: 100,
    })

    // Assert
    expect(day.total).toBe(2)
    expect(day.lines.map(({ title }) => title)).toEqual([
      'Shorter form',
      'Newer text',
    ])
  })

  test('an undone line does not count, although the archive still has it as finished', () => {
    // Arrange
    const state = {
      ...buildDeviceWorkspace(),
      completions: line(1, '2026-12-28T03:00:00Z', {
        cancelled: true,
        restored: true,
        revision: 2,
      }),
    }

    // Act
    const year = finishedYear(
      state,
      archiveOf(line(1, '2026-12-28T03:00:00Z')),
      { lastDay: '2026-12-31', timezone: 'Asia/Tokyo' },
    )

    // Assert
    expect(year).toEqual({ days: [], total: 0 })
  })

  test('the year has 365 days: its first day counts, the day before it and tomorrow do not', () => {
    // Arrange
    const state = {
      ...buildDeviceWorkspace(),
      completions: {
        ...line(1, '2025-12-31T14:59:59Z'), // December 31, 2025, 23:59 in Tokyo
        ...line(2, '2025-12-31T15:00:00Z'), // January 1, 2026, 00:00 in Tokyo
        ...line(3, '2026-12-31T14:59:59Z'), // December 31, 2026, 23:59 in Tokyo
        ...line(4, '2026-12-31T15:00:00Z'), // January 1, 2027, 00:00 in Tokyo
      },
    }

    // Act
    const year = finishedYear(state, null, {
      lastDay: '2026-12-31',
      timezone: 'Asia/Tokyo',
    })

    // Assert
    expect(year).toEqual({
      days: [
        { day: '2026-01-01', count: 1 },
        { day: '2026-12-31', count: 1 },
      ],
      total: 2,
    })
  })

  test('after a flight each line has the day that the new time zone gives it', () => {
    // Arrange: finished in Tokyo at 23:30 on December 30 and at 08:00 on December 31.
    const state = {
      ...buildDeviceWorkspace(),
      completions: {
        ...line(1, '2026-12-30T14:30:00Z'),
        ...line(2, '2026-12-30T23:00:00Z'),
      },
    }

    // Act
    const inTokyo = finishedYear(state, null, {
      lastDay: '2026-12-31',
      timezone: 'Asia/Tokyo',
    })
    const inNewYork = finishedYear(state, null, {
      lastDay: '2026-12-31',
      timezone: 'America/New_York',
    })

    // Assert
    expect(inTokyo.days).toEqual([
      { day: '2026-12-30', count: 1 },
      { day: '2026-12-31', count: 1 },
    ])
    expect(inNewYork.days).toEqual([{ day: '2026-12-30', count: 2 }])
  })

  test('a line in each half hour around both clock changes is on exactly one day', () => {
    // Arrange: 48 hours around March 8 and 48 hours around November 1 in New York.
    const completions = Object.fromEntries(
      ['2026-03-07T17:00:00Z', '2026-10-31T16:00:00Z'].flatMap((from, part) =>
        Array.from({ length: 96 }, (_, half) =>
          Object.entries(
            line(
              part * 100 + half + 1,
              new Date(Date.parse(from) + half * 18e5).toISOString(),
            ),
          ),
        ).flat(),
      ),
    )
    const state = { ...buildDeviceWorkspace(), completions }

    // Act
    const { days, total } = finishedYear(state, null, {
      lastDay: '2026-12-31',
      timezone: 'America/New_York',
    })

    // Assert
    expect(total).toBe(192)
    expect(days).toEqual([
      { day: '2026-03-07', count: 24 },
      { day: '2026-03-08', count: 46 },
      { day: '2026-03-09', count: 26 },
      { day: '2026-10-31', count: 24 },
      { day: '2026-11-01', count: 50 },
      { day: '2026-11-02', count: 22 },
    ])
  })
})

// Value: protects=what a person reads for a day; fails_when=the order jumps between pages, a line has a deleted
// category, or a line without text goes missing; no_claim=none beyond protects.
describe('the finished lines of a day', () => {
  test('the newest line comes first, and the pages follow each other without a gap', () => {
    // Arrange: two lines of the same moment have to keep their order too.
    const state = {
      ...buildDeviceWorkspace(),
      completions: {
        ...line(1, '2026-12-31T01:00:00Z'),
        ...line(3, '2026-12-31T05:00:00Z'),
        ...line(2, '2026-12-31T05:00:00Z'),
        ...line(4, '2026-12-31T06:00:00Z'),
      },
    }
    const page = (offset: number) =>
      finishedDay(state, null, {
        day: '2026-12-31',
        timezone: 'Asia/Tokyo',
        offset,
        limit: 2,
      })

    // Act
    const first = page(0)
    const second = page(2)

    // Assert
    expect(first.total).toBe(4)
    expect(first.lines.map(({ title }) => title)).toEqual(['Line 4', 'Line 2'])
    expect(second.lines.map(({ title }) => title)).toEqual(['Line 3', 'Line 1'])
  })

  test('a line whose category was deleted has the category that took over', () => {
    // Arrange
    const state = {
      ...buildDeviceWorkspace({ categoryCount: 2 }),
      categoryMoves: { [categoryUuid(1)]: categoryUuid(2) },
    }

    // Act
    const { lines } = finishedDay(
      state,
      archiveOf(line(1, '2026-12-28T03:00:00Z')),
      { day: '2026-12-28', timezone: 'Asia/Tokyo', offset: 0, limit: 100 },
    )

    // Assert
    expect(lines[0]?.categoryId).toBe('00000000-0000-4000-8000-000000000002')
  })

  test('a line of which an older version kept only the time still counts, without a text', () => {
    // Arrange
    const state = buildDeviceWorkspace()
    state.migration.dashboardOnly[uuid(1)] = {
      completedAt: Date.parse('2026-12-28T03:00:00Z'),
      originalCategoryId: categoryUuid(1),
      cancelled: false,
    }

    // Act
    const { total, lines } = finishedDay(state, null, {
      day: '2026-12-28',
      timezone: 'Asia/Tokyo',
      offset: 0,
      limit: 100,
    })

    // Assert
    expect(total).toBe(1)
    expect(lines).toEqual([
      {
        id: 'a0000000-0000-4000-8000-000000000001',
        title: null,
        completedAt: 1_798_426_800_000,
        timezone: null,
        categoryId: null,
      },
    ])
  })
})

/** Starts the real storage worker on a workspace and an archive in their own folder.
 * @example const { worker, directory } = await startWorker(completions, archive)
 */
async function startWorker(
  completions: Record<string, OfflineCompletion>,
  archive: WorkspaceArchive | null,
) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-year-'))
  await new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  }).initialize({
    ...buildDeviceWorkspace({ notes: { 1: 'Send the invoice' } }),
    completions,
  })
  if (archive)
    await new AtomicWorkspaceFile({
      directory,
      ownerId: DEVICE_OWNER_ID,
      fileName: DEVICE_ARCHIVE_FILE_NAME,
      parse: WorkspaceArchiveSchema.parse,
    }).initialize(archive)
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: DEVICE_OWNER_ID,
    script: new URL('./workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  onTestFinished(async () => {
    await worker.close()
    await rm(directory, { recursive: true })
  })
  return { worker, directory }
}

// Value: protects=Undo and a corrected time change the year at once, also for a line that only the archive has;
// fails_when=an answer is kept from before the change; no_claim=the window, which NativeEditor's tests cover.
test('Undo and a corrected time move an archived line in the next answer of the storage worker', async () => {
  // Arrange
  const { worker } = await startWorker(
    line(1, '2026-12-28T03:00:00Z'),
    archiveOf({
      ...line(2, '2026-12-20T03:00:00Z'),
      ...line(3, '2026-12-20T04:00:00Z'),
    }),
  )
  const query = { lastDay: '2026-12-31', timezone: 'Asia/Tokyo' }
  const before = await worker.call('finishedYear', query)

  // Act
  await worker.call('command', {
    type: 'undo',
    commandId: randomUUID(),
    completionId: uuid(2),
  })
  await worker.call('command', {
    type: 'correctTime',
    commandId: randomUUID(),
    completionId: uuid(1),
    completedAt: Date.parse('2026-12-24T03:00:00Z'),
  })
  const after = await worker.call('finishedYear', query)

  // Assert
  expect(before).toEqual({
    days: [
      { day: '2026-12-20', count: 2 },
      { day: '2026-12-28', count: 1 },
    ],
    total: 3,
    isArchiveUnreadable: false,
  })
  expect(after).toEqual({
    days: [
      { day: '2026-12-20', count: 1 },
      { day: '2026-12-24', count: 1 },
    ],
    total: 2,
    isArchiveUnreadable: false,
  })
})

// Value: protects=the lines of the last days stay readable when the archive is damaged, and the gap is named;
// fails_when=the whole year fails, or the gap is hidden; no_claim=how the window says it.
test('a damaged archive is reported and hides only its own lines', async () => {
  // Arrange
  const { worker, directory } = await startWorker(
    line(1, '2026-12-31T03:00:00Z'),
    archiveOf(line(2, '2026-12-20T03:00:00Z')),
  )
  await writeFile(join(directory, 'device-archive.json'), '{ "damaged": ')

  // Act
  const year = await worker.call('finishedYear', {
    lastDay: '2026-12-31',
    timezone: 'Asia/Tokyo',
  })
  const day = await worker.call('finishedDay', {
    day: '2026-12-31',
    timezone: 'Asia/Tokyo',
    offset: 0,
    limit: 100,
  })

  // Assert
  expect(year).toEqual({
    days: [{ day: '2026-12-31', count: 1 }],
    total: 1,
    isArchiveUnreadable: true,
  })
  expect(day).toMatchObject({
    total: 1,
    lines: [{ title: 'Line 1' }],
    isArchiveUnreadable: true,
  })
})

// Value: protects=the same for an archive that the disk does not give out, such as one without permission;
// fails_when=only damaged content counts as unreadable; no_claim=none beyond protects.
test('an archive that cannot be opened is reported and hides only its own lines', async () => {
  // Arrange: a folder in its place fails to open for every user, root included.
  const { worker, directory } = await startWorker(
    line(1, '2026-12-31T03:00:00Z'),
    null,
  )
  await mkdir(join(directory, 'device-archive.json'))

  // Act
  const year = await worker.call('finishedYear', {
    lastDay: '2026-12-31',
    timezone: 'Asia/Tokyo',
  })

  // Assert
  expect(year).toEqual({
    days: [{ day: '2026-12-31', count: 1 }],
    total: 1,
    isArchiveUnreadable: true,
  })
})

test('a Mac that has no archive yet is no damage', async () => {
  // Arrange
  const { worker } = await startWorker(line(1, '2026-12-31T03:00:00Z'), null)

  // Act
  const year = await worker.call('finishedYear', {
    lastDay: '2026-12-31',
    timezone: 'Asia/Tokyo',
  })

  // Assert
  expect(year.total).toBe(1)
  expect(year.isArchiveUnreadable).toBe(false)
})
