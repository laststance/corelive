import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  OfflineWorkspaceSchema,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test } from 'vitest'

import { AtomicWorkspaceFile } from './AtomicWorkspaceFile'
import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { readDraftNow } from './readDraftNow'
import { WorkspaceService } from './WorkspaceService'

const GENERAL = categoryUuid(1)
const WORK = categoryUuid(2)
const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true })
})

/** A workspace with two notes, and a disk that takes its time and can refuse.
 * @example const { start, letGo } = await createSlowDisk(); const writing = await start(command); letGo('refuse')
 */
async function createSlowDisk() {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-draft-now-'))
  folders.push(directory)
  let isSlow = false
  let hasBegun = (): void => undefined
  let letGo = (_end: 'write' | 'refuse'): void => undefined
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: 'device',
    parse: (value) => OfflineWorkspaceSchema.parse(value),
    onStage: async (stage): Promise<void> => {
      if (!isSlow || stage !== 'file-flushed') return
      const end = new Promise<string>((done) => (letGo = done))
      hasBegun()
      if ((await end) === 'refuse') throw new Error('The disk refuses')
    },
  })
  await file.initialize(
    buildDeviceWorkspace({
      categoryCount: 2,
      notes: { 1: 'Tea', 2: 'Reply to Ada' },
    }),
  )
  const service = new WorkspaceService(file)
  const read = async (categoryId: string): Promise<[string, string]> => {
    const note = await readDraftNow(file, categoryId)
    return [note.categoryId, note.draft.rows.map(({ text }) => text).join('\n')]
  }
  return {
    read,
    /** Begins a command, and comes back while the disk is writing it. */
    start: async (command: WorkspaceCommand) => {
      isSlow = true
      const begun = new Promise<void>((done) => (hasBegun = done))
      const ending = service.execute(command).then(
        () => 'written',
        () => 'refused',
      )
      await begun
      return { ending }
    },
    letGo: (end: 'write' | 'refuse'): void => {
      isSlow = false
      letGo(end)
    },
  }
}
const merge: WorkspaceCommand = {
  type: 'categoryDelete',
  commandId: randomUUID(),
  categoryId: WORK,
  destinationId: GENERAL,
}

// Value: protects=letters typed right after a choice, while a merge of two categories is being written; fails_when=the chosen note has the rows of the merge already, the page takes its letters along, and the disk refuses the merge in the end; no_claim=what the page does with the rows, see DurableEditorStore.choice.test.ts.
test('until a merge is on the disk, both notes answer as they were before', async () => {
  // Arrange
  const disk = await createSlowDisk()

  // Act
  const { ending } = await disk.start(merge)

  // Assert
  expect(await disk.read(WORK)).toEqual([WORK, 'Reply to Ada'])
  expect(await disk.read(GENERAL)).toEqual([GENERAL, 'Tea'])

  // Act
  disk.letGo('refuse')

  // Assert
  expect(await ending).toBe('refused')
  expect(await disk.read(WORK)).toEqual([WORK, 'Reply to Ada'])
  expect(await disk.read(GENERAL)).toEqual([GENERAL, 'Tea'])
})

// Value: protects=the newest rows of a chosen note; fails_when=a merge that is on the disk, or a line that an agent is saving now, is missing in them; no_claim=how long the disk takes.
test('a merge that is written, and any other change that is being written, are in the answer', async () => {
  // Arrange
  const disk = await createSlowDisk()

  // Act
  const merging = await disk.start(merge)
  disk.letGo('write')
  expect(await merging.ending).toBe('written')

  // Assert
  expect(await disk.read(WORK)).toEqual([GENERAL, 'Tea\n\nReply to Ada'])

  // Act: an agent saves another line
  const saving = await disk.start({
    type: 'save',
    commandId: randomUUID(),
    categoryId: GENERAL,
    baseRevision: 1,
    rows: [{ id: randomUUID(), text: 'Milk' }],
  })

  // Assert
  expect(await disk.read(GENERAL)).toEqual([GENERAL, 'Milk'])
  disk.letGo('write')
  expect(await saving.ending).toBe('written')
})
