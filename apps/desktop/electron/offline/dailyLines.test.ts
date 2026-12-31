/**
 * @fileoverview Lines that CoreLive adds to a note once a day, on real files with a moving clock.
 *
 * Value: protects=the writer finds each daily line once per day and loses nothing they wrote; fails_when=a
 * restart, a later check or an edit of the list adds a line twice, or a finished one returns the same day;
 * no_claim=the timer that starts the check and the open editor, which the VM check covers.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { workspaceView } from './workspace-worker-protocol'
import { WorkspaceService } from './WorkspaceService'

const DAY = 24 * 60 * 60 * 1000
const general = categoryUuid(1)
const work = categoryUuid(2)
const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map(async (path) => rm(path, { recursive: true })),
  )
})

/**
 * Opens a workspace with a clock the test can move.
 * @param note - What the General note holds at first.
 * @example const { service, clock, note } = await openWorkspace('Buy milk')
 */
async function openWorkspace(note = '') {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-daily-'))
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
      categoryNames: ['General', 'Work'],
      notes: { 1: note },
    }),
  )
  // Noon, so that adding whole days never lands on another date in any time zone.
  const clock = { now: new Date(2026, 11, 31, 12).getTime() }
  const service = new WorkspaceService(file, () => clock.now)
  return {
    clock,
    /** Opens the saved files again, as after a restart. */
    reopen: (): WorkspaceService =>
      new WorkspaceService(openFile(), () => clock.now),
    service,
    /** Saves the daily list the way the Settings form does. */
    save: async (lines: string[], categoryId = general) =>
      service.execute({
        type: 'dailyLinesSet',
        commandId: randomUUID(),
        categoryId,
        lines,
      }),
    /** Finishes the line with this text, as Command+Enter does. */
    finish: async (text: string): Promise<void> => {
      const draft = (await file.read()).drafts[general]!
      await service.execute({
        type: 'complete',
        commandId: randomUUID(),
        completionId: randomUUID(),
        categoryId: general,
        baseRevision: draft.revision,
        rowId: draft.rows.find((row) => row.text === text)!.id,
        completedAt: clock.now,
        timezone: 'Asia/Tokyo',
      })
    },
    note: async (categoryId = general) =>
      (await file.read()).drafts[categoryId]!.rows.map(({ text }) => text),
    read: async () => file.read(),
    /** Marks a category as a sync does after it was deleted on the dashboard. */
    removeOnDashboard: async (categoryId: string) =>
      file.update((state) => ({
        ...state,
        categories: state.categories.map((category) =>
          category.id === categoryId
            ? { ...category, removed: true }
            : category,
        ),
      })),
  }
}

test('saving the list puts its lines at the end of the note at once', async () => {
  // Arrange
  const workspace = await openWorkspace('Buy milk')

  // Act
  await workspace.save(['Run', 'Read', '- [ ] Run'])

  // Assert
  expect(await workspace.note()).toEqual(['Buy milk', 'Run', 'Read'])
})

test('the next day adds the finished lines again, once, also after a restart', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run', 'Read'])
  await workspace.finish('Run')
  await workspace.finish('Read')
  await workspace.service.addDailyLines()
  expect(await workspace.note()).toEqual(['- [x] Run', '- [x] Read'])

  // Act
  workspace.clock.now += DAY
  await workspace.service.addDailyLines()
  await workspace.reopen().addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual([
    '- [x] Run',
    '- [x] Read',
    'Run',
    'Read',
  ])
})

test('a line that is still open the next day is not added a second time', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run', 'Read'])
  await workspace.finish('Read')

  // Act
  workspace.clock.now += DAY
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['Run', '- [x] Read', 'Read'])
})

test('a line put on the list later the same day arrives alone; a finished one does not return', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])
  await workspace.finish('Run')

  // Act
  await workspace.save(['Run', 'Stretch'])

  // Assert
  expect(await workspace.note()).toEqual(['- [x] Run', 'Stretch'])
})

test('an empty list stops the daily lines and leaves the note alone', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])

  // Act
  await workspace.save([])
  workspace.clock.now += DAY
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['Run'])
})

test('after its category is deleted, the lines arrive where its writing went', async () => {
  // Arrange
  const workspace = await openWorkspace('Buy milk')
  await workspace.save(['Plan the day'], work)
  await workspace.service.execute({
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: work,
    destinationId: general,
  })
  const afterDelete = await workspace.note()

  // Act
  workspace.clock.now += DAY
  await workspace.finish('Plan the day')
  await workspace.service.addDailyLines()

  // Assert
  expect(afterDelete.filter((text) => text === 'Plan the day')).toHaveLength(1)
  expect((await workspace.note()).at(-1)).toBe('Plan the day')
  expect(workspaceView(await workspace.read()).dailyLines).toEqual({
    categoryId: general,
    lines: ['Plan the day'],
  })
})

test('a note without room stays as it is and is not tried again that day', async () => {
  // Arrange
  const full = 'x'.repeat(51_000)
  const workspace = await openWorkspace(full)

  // Act
  await workspace.save(['Run'])
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual([full])
  expect((await workspace.read()).dailyLines.lastAddedDay).toBe('2026-12-31')
})

test('a clock that goes back one day adds nothing', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])
  await workspace.finish('Run')

  // Act
  workspace.clock.now -= DAY
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['- [x] Run'])
})

test('when midnight passes while an earlier write finishes, the lines belong to the new day', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])
  await workspace.finish('Run')
  workspace.clock.now += DAY
  const earlier = workspace.service.execute({
    type: 'select',
    commandId: randomUUID(),
    categoryId: work,
  })

  // Act
  const due = workspace.service.addDailyLines()
  workspace.clock.now += DAY
  await Promise.all([earlier, due])

  // Assert
  expect((await workspace.read()).dailyLines.lastAddedDay).toBe('2027-01-02')
})

test('while a category removed on the dashboard waits for a place for its writing, the lines go to the default category', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'], work)
  await workspace.removeOnDashboard(work)
  workspace.clock.now += DAY

  // Act
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toContain('Run')
  expect(await workspace.note(work)).toEqual(['Run'])
})

test('a line that starts with a pasted no-break space is found, open and finished', async () => {
  // Arrange
  const workspace = await openWorkspace('\u00a0- [ ] Run\n\u00a0- [x] Read')

  // Act
  await workspace.save(['Run', 'Read'])

  // Assert
  expect(await workspace.note()).toEqual([
    '\u00a0- [ ] Run',
    '\u00a0- [x] Read',
    'Read',
  ])
})

test('saving the list after a trip west does not add a finished line again when the same date comes back', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])
  await workspace.finish('Run')
  workspace.clock.now -= DAY
  await workspace.save(['Run'])

  // Act
  workspace.clock.now += DAY
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['- [x] Run'])
})

test('after a clock that was wrong by a year, saving the list starts the daily lines again', async () => {
  // Arrange
  const workspace = await openWorkspace()
  workspace.clock.now += 365 * DAY
  await workspace.save(['Run'])
  await workspace.finish('Run')
  workspace.clock.now -= 365 * DAY
  await workspace.save(['Run'])

  // Act
  workspace.clock.now += DAY
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['- [x] Run', 'Run'])
})

test('a list for a category that does not exist is refused', async () => {
  // Arrange
  const workspace = await openWorkspace()

  // Act / Assert
  await expect(workspace.save(['Run'], randomUUID())).rejects.toMatchObject({
    reason: 'category-unavailable',
  })
})

// Value: protects=the daily lines after the Mac's clock was wrong once; fails_when=nothing is added until the wrong date comes; no_claim=none beyond protects.
test('one start with a clock a month ahead does not stop the lines of the next days', async () => {
  // Arrange
  const workspace = await openWorkspace()
  await workspace.save(['Run'])
  workspace.clock.now += 30 * DAY
  await workspace.service.addDailyLines()
  await workspace.finish('Run')
  workspace.clock.now -= 29 * DAY

  // Act
  await workspace.service.addDailyLines()

  // Assert
  expect(await workspace.note()).toEqual(['- [x] Run', 'Run'])
})

// Value: protects=a daily line that is written with spaces before it; fails_when=CoreLive cuts them or takes a line break; no_claim=the form, which splits its text at line breaks.
test('a daily line is added as it was written, and one with a line break is refused', async () => {
  // Arrange
  const workspace = await openWorkspace()

  // Act
  await workspace.save(['Plan', '  - [ ] Read the plan'])

  // Assert
  expect(await workspace.note()).toEqual(['Plan', '  - [ ] Read the plan'])
  await expect(workspace.save(['Plan\nRun'])).rejects.toThrow()
  await expect(workspace.save(['   '])).rejects.toThrow()
})
