/**
 * CoreLive for Mac without its windows, for the tests of two Macs.
 *
 * Test support. The files, the commands, the sync loop and the requests are those of the app. Only the
 * thread between the loop and the files is left out, and {@link Connection} can lose or hold an answer.
 *
 * @module test/twoMacs/TestMac
 */
import { randomUUID } from 'node:crypto'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'
import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  validateWorkspaceChange,
  WorkspaceArchiveSchema,
  type OfflineCompletion,
  type OfflineWorkspace,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'

import {
  AtomicWorkspaceFile,
  WorkspaceFileError,
} from '../../../../desktop/electron/offline/AtomicWorkspaceFile'
import { createSyncTransport } from '../../../../desktop/electron/offline/createSyncTransport'
import { buildDeviceWorkspace } from '../../../../desktop/electron/offline/deviceWorkspaceFixture'
import { buildSyncDetails } from '../../../../desktop/electron/offline/syncDetails'
import {
  SyncLoop,
  type SyncAccountContext,
} from '../../../../desktop/electron/offline/SyncLoop'
import {
  workspaceView,
  type WorkspaceWorkerCalls,
} from '../../../../desktop/electron/offline/workspace-worker-protocol'
import { checkpointIdentities } from '../../../../desktop/electron/offline/workspaceCounts'
import {
  WorkspaceCommandError,
  WorkspaceService,
} from '../../../../desktop/electron/offline/WorkspaceService'

import type { Person } from './Person'

/** What happens to the requests of a Mac. */
type Connection =
  | 'online'
  /** The request never arrives. */
  | 'offline'
  /** The server does what the Mac asks for, and the Mac does not hear of it. */
  | 'answers get lost'
  /** The Mac can read, and its changes never arrive. */
  | 'changes get lost'
  /** The Mac hears of the categories, and the connection ends before its finished lines are sent. */
  | 'breaks before the lines'

/** Without the ids that a command always gets: tests name what a person does. */
type Act<Command> = Command extends unknown ? Omit<Command, 'commandId'> : never

type Input<Type extends keyof WorkspaceWorkerCalls> =
  WorkspaceWorkerCalls[Type]['input']

/** Where a Mac gets its time and its new ids from. A test that has to run the same way twice gives its own. */
export interface ClockAndIds {
  now: () => number
  nextId: () => string
}

const REAL_CLOCK_AND_IDS: ClockAndIds = { now: Date.now, nextId: randomUUID }

/** The files of a Mac with the readers of the app.
 * @example const { workspace } = openFiles(directory)
 */
function openFiles(directory: string) {
  const files = { directory, ownerId: DEVICE_OWNER_ID }
  return {
    workspace: new AtomicWorkspaceFile({
      ...files,
      fileName: DEVICE_WORKSPACE_FILE_NAME,
      parse: OfflineWorkspaceSchema.parse,
      validateChange: validateWorkspaceChange,
    }),
    archive: new AtomicWorkspaceFile({
      ...files,
      fileName: DEVICE_ARCHIVE_FILE_NAME,
      parse: WorkspaceArchiveSchema.parse,
    }),
  }
}

export class TestMac {
  connection: Connection = 'online'
  /** Runs when the server has answered a change, and this Mac has not heard of it yet. */
  whileAnswerIsOnItsWay: (() => Promise<void>) | null = null
  /** What the server said when it broke. The app only shows that it is offline. */
  serverError: string | null = null
  service: WorkspaceService

  private constructor(
    private readonly person: Person,
    private readonly directory: string,
    private readonly source: ClockAndIds,
  ) {
    this.service = this.openService()
  }

  private openService(): WorkspaceService {
    const { workspace, archive } = openFiles(this.directory)
    return new WorkspaceService(
      workspace,
      this.source.now,
      this.source.nextId,
      archive,
    )
  }

  /** A new Mac of this person, with one empty note or with what it already has.
   * @example const mac = await TestMac.unpack(person)
   */
  static async unpack(
    person: Person,
    source: ClockAndIds = REAL_CLOCK_AND_IDS,
    workspace = buildDeviceWorkspace(),
  ): Promise<TestMac> {
    const mac = new TestMac(
      person,
      await mkdtemp(join(tmpdir(), 'corelive-two-macs-')),
      source,
    )
    await mac.service.file.initialize(workspace)
    return mac
  }

  /** A second Mac that got the files of this one, as Migration Assistant or a backup brings them.
   * @example const newMac = await oldMac.copy()
   */
  async copy(): Promise<TestMac> {
    const directory = await mkdtemp(join(tmpdir(), 'corelive-two-macs-'))
    await cp(this.directory, directory, { recursive: true })
    return new TestMac(this.person, directory, this.source)
  }

  /** Quits CoreLive and opens it again, with the work that the storage thread does then.
   * See `openWorkspace` and `scheduleArchive` in workspace-worker.ts.
   */
  async reopen(): Promise<void> {
    this.service = this.openService()
    await this.service.mendFile()
    await this.service.dropDerivableEntries()
    await this.doDueWork()
    await this.service.archiveSettled()
  }

  /** What the storage thread does at least once a minute: finished lines whose time has come leave the note. */
  async doDueWork(): Promise<void> {
    await this.service.clearDue()
    await this.service.addDailyLines()
  }

  /** Reads both files from the disk as CoreLive does at its start, without what this Mac still knows.
   * It does not mend them first, because CoreLive should never write a file that needs it.
   * @throws When CoreLive could not show them.
   * @example const workspace = await mac.readAfterStart()
   */
  async readAfterStart(): Promise<OfflineWorkspace> {
    const { workspace, archive } = openFiles(this.directory)
    const state = await workspace.read()
    workspaceView(state)
    await archive.read().catch((error: unknown) => {
      // A Mac that has put no line away yet has no archive.
      if (!(error instanceof WorkspaceFileError && error.reason === 'missing'))
        throw error
    })
    return state
  }

  async throwAway(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true })
  }

  async read(): Promise<OfflineWorkspace> {
    return this.service.file.read()
  }

  async act(command: Act<WorkspaceCommand>): Promise<OfflineWorkspace> {
    return this.service.execute({ ...command, commandId: this.source.nextId() })
  }

  /** Finds a category by the name that the list shows: a subcategory has both names.
   * @example await this.categoryId('Work / Books')
   */
  private async categoryId(path: string): Promise<string> {
    const { categories } = await this.read()
    const live = categories.filter(
      ({ removed, historical }) => !removed && !historical,
    )
    const { paths } = createCategoryHierarchy(live)
    const found = live.find(({ id }) => paths.get(id) === path)
    if (!found) throw new Error(`This Mac has no category ${path}`)
    return found.id
  }

  /** Writes a line at the end of a note.
   * @returns The id of its row.
   */
  async write(text: string, category = 'General'): Promise<string> {
    const categoryId = await this.categoryId(category)
    const before = (await this.read()).drafts[categoryId]!
    const rowId = this.source.nextId()
    const isEmpty = before.rows.length === 1 && before.rows[0]!.text === ''
    await this.act({
      type: 'save',
      categoryId,
      baseRevision: before.revision,
      rows: [...(isEmpty ? [] : before.rows), { id: rowId, text }],
    })
    return rowId
  }

  /** Writes a line at the end of a note and presses Command+Return.
   * @returns The id of the finished line.
   * @example const tea = await mac.finish('Tea', 'Home')
   */
  async finish(title: string, category = 'General'): Promise<string> {
    return this.finishRow(await this.write(title, category))
  }

  /** Presses Command+Return on a line that stands in a note.
   * @param completedAt - Redo gives the time at which the line was finished first.
   * @returns The id of the finished line.
   * @example const tea = await mac.finishRow(rowId)
   */
  async finishRow(
    rowId: string,
    completedAt = this.source.now() - 1,
  ): Promise<string> {
    const [categoryId, note] = await this.noteWith(({ id }) => id === rowId)
    const completionId = this.source.nextId()
    await this.act({
      type: 'complete',
      categoryId,
      baseRevision: note.revision,
      rowId,
      completionId,
      completedAt,
      timezone: 'Asia/Tokyo',
    })
    return completionId
  }

  /** Finds the note with a line, also in a category that the website has deleted. */
  private async noteWith(isLine: (row: DraftRow) => boolean) {
    const { drafts } = await this.read()
    const found = Object.entries(drafts).find(([, { rows }]) =>
      rows.some(isLine),
    )
    if (!found) throw new Error('No note of this Mac has the line')
    return found
  }

  /** Writes other words into a line, or takes the line out of its note.
   * @example await mac.rewrite(rowId, null) // the line is gone
   */
  async rewrite(rowId: string, text: string | null): Promise<void> {
    const [categoryId, note] = await this.noteWith(({ id }) => id === rowId)
    const rows = note.rows.flatMap((row) => {
      if (row.id !== rowId) return [row]
      return text === null ? [] : [{ ...row, text }]
    })
    // The editor keeps an empty note as one empty line.
    if (!rows.length) rows.push({ id: this.source.nextId(), text: '' })
    await this.act({
      type: 'save',
      categoryId,
      baseRevision: note.revision,
      rows,
    })
  }

  /** @returns The opened line, which the editor keeps for Redo. */
  async undo(completionId: string): Promise<OfflineCompletion> {
    const { completions } = await this.act({ type: 'undo', completionId })
    return completions[completionId]!
  }

  /** Finishes a line again after Undo, with its old time and category, as `finishAgain` in DurableEditorStore.ts does.
   * @param undone - What {@link undo} has returned.
   * @returns The id of the new finished line.
   */
  async redo(undone: OfflineCompletion): Promise<string> {
    const completionId = await this.finishRow(undone.lineId, undone.completedAt)
    const [noteId] = await this.noteWith(({ id }) => id === undone.lineId)
    if (undone.categoryId !== noteId)
      await this.act({
        type: 'moveCompletion',
        completionId,
        categoryId: undone.categoryId,
      }).catch((error: unknown) => {
        // The category was deleted meanwhile, so the line stays finished in the one of its note.
        if (!(error instanceof WorkspaceCommandError)) throw error
      })
    return completionId
  }

  /** Gives a finished line another category, as "Change category" in Details does. */
  async move(completionId: string, category: string): Promise<void> {
    await this.act({
      type: 'moveCompletion',
      completionId,
      categoryId: await this.categoryId(category),
    })
  }

  async correctTime(completionId: string, completedAt: number): Promise<void> {
    await this.act({ type: 'correctTime', completionId, completedAt })
  }

  /** @returns The id that the category has on this Mac. */
  async createCategory(name: string, inside?: string): Promise<string> {
    const categoryId = this.source.nextId()
    await this.act({
      type: 'categoryCreate',
      categoryId,
      name,
      color: 'green',
      parentId: inside === undefined ? null : await this.categoryId(inside),
    })
    return categoryId
  }

  async openCategory(name: string): Promise<void> {
    await this.act({ type: 'select', categoryId: await this.categoryId(name) })
  }

  async renameCategory(name: string, to: string): Promise<void> {
    await this.act({
      type: 'categoryRename',
      categoryId: await this.categoryId(name),
      name: to,
    })
  }

  /** Puts a category into another one, or makes it a main category with null. */
  async moveCategory(name: string, inside: string | null): Promise<void> {
    await this.act({
      type: 'categoryReparent',
      categoryId: await this.categoryId(name),
      parentId: inside === null ? null : await this.categoryId(inside),
    })
  }

  /** The person presses "Move writing" for a category that the website has deleted. */
  async moveWriting(deletedId: string, into: string): Promise<void> {
    await this.act({
      type: 'moveCategory',
      sourceId: deletedId,
      destinationId: await this.categoryId(into),
    })
  }

  async deleteCategory(name: string, into: string): Promise<void> {
    await this.act({
      type: 'categoryDelete',
      categoryId: await this.categoryId(name),
      destinationId: await this.categoryId(into),
    })
  }

  /** The categories that the list at the top left shows. */
  async categories(): Promise<string[]> {
    const { categories } = await this.read()
    return categories
      .filter((category) => !category.removed && !category.historical)
      .map((category) => category.name)
  }

  /** The text of a note, as the editor shows it. */
  async note(category: string): Promise<string> {
    const { drafts } = await this.read()
    return drafts[await this.categoryId(category)]!.rows.map(
      (row) => row.text,
    ).join('\n')
  }

  /** Turns "Clear finished lines" on or off in Settings. */
  async clearFinishedLines(isOn: boolean): Promise<void> {
    await this.act({
      type: 'preferences',
      expectedRevision: (await this.read()).preferences.revision,
      patch: { liveEditorClearOnComplete: isOn },
    })
  }

  /** The finished lines that Details lists, newest first, also those of the archive. */
  async details(): Promise<OfflineCompletion[]> {
    const { completions } = await this.service.undoable({
      offset: 0,
      limit: 1000,
    })
    return completions
  }

  /** What "Sync details" lists in Settings. */
  async syncDetails() {
    return buildSyncDetails(await this.read())
  }

  /** The person gives the subcategory that stops a deletion another name in "Sync details". */
  async renameBlockingChild(name: string): Promise<void> {
    const { rows } = await this.syncDetails()
    await this.act({
      type: 'syncDetailAction',
      rowId: rows.find(({ type }) => type === 'delete-blocked')!.id,
      action: 'choose-another-name',
      name,
    })
  }

  /** Runs the sync loop until nothing changes on this Mac any more.
   * @returns How each pass ended.
   * @example expect(await mac.sync()).toEqual(['idle', 'idle'])
   */
  async sync(): Promise<string[]> {
    const ends: string[] = []
    for (let pass = 0; pass < 10; pass++) {
      const before = await this.fingerprint()
      ends.push(await this.pass())
      if (ends.at(-1) !== 'idle' || before === (await this.fingerprint()))
        return ends
    }
    throw new Error('The sync does not come to rest')
  }

  /** What a pass can change, without the times at which it looked. */
  private async fingerprint(): Promise<string> {
    const state = await this.read()
    return JSON.stringify([
      state.categories,
      state.drafts,
      state.completions,
      state.retiredCompletions,
      state.outbox,
      state.categoryOutbox,
      state.categoryMoves,
      state.binding && { ...state.binding, lastSyncedAt: null },
    ])
  }

  /** Runs one pass of the sync loop. */
  async pass(): Promise<string> {
    const context: SyncAccountContext = {
      ownerId: this.person.clerkId,
      generation: 1,
      // Only what the loop asks for; the app sends the same calls to a thread.
      worker: {
        call: (async (type: keyof TestMac['thread'], input: never) =>
          this.thread[type](input)) as SyncAccountContext['worker']['call'],
      },
    }
    return new Promise((resolve, reject) => {
      const loop = new SyncLoop({
        context: () => context,
        broker: {
          acquire: async (expectedAccountId, generation) => ({
            status: 'ready',
            credential: {
              status: 'ready',
              requestId: randomUUID(),
              expectedAccountId,
              accountId: this.person.clerkId,
              generation,
              token: this.person.clerkId,
            },
          }),
        },
        transport: (token) =>
          createSyncTransport('http://localhost', token, this.fetch),
        onView: () => undefined,
        onStatus: (status) => {
          if (status === 'syncing') return
          loop.stop().then(() => resolve(status), reject)
        },
        random: () => 0,
      })
      loop.wake()
    })
  }

  private readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    const isChange = request.url.endsWith('/syncApply')
    const isLost =
      this.connection === 'offline' ||
      (isChange && this.connection === 'changes get lost') ||
      (this.connection === 'breaks before the lines' &&
        request.url.endsWith('/completed/syncApply'))
    if (isLost) throw new TypeError('Failed to fetch')
    const response = await this.person.answer(request)
    if (response.status >= 500)
      this.serverError = `${response.status} from ${request.url}: ${await response.clone().text()}`
    if (!isChange) return response
    if (this.connection === 'answers get lost')
      throw new TypeError('Failed to fetch')
    const meanwhile = this.whileAnswerIsOnItsWay
    // Once: what happens then can take a whole sync of another Mac.
    this.whileAnswerIsOnItsWay = null
    await meanwhile?.()
    return response
  }

  /** The part of the storage thread that the sync loop uses; see `dispatch` in workspace-worker.ts. */
  private readonly thread = {
    pending: async ({ limit }: Input<'pending'>) =>
      this.service.pendingWork(limit),
    markSentBatch: async ({ accountId, limit }: Input<'markSentBatch'>) =>
      this.service.markSentBatch(accountId, limit),
    receipts: async ({ accountId, receipts }: Input<'receipts'>) =>
      this.service.acceptReceipts(accountId, receipts),
    markSynced: async ({ accountId, at }: Input<'markSynced'>) =>
      this.service.markSynced(accountId, at),
    checkpoint: async (input: Input<'checkpoint'>) =>
      this.service.checkpoint(
        input.accountId,
        input.expectedRevision,
        input.checkpoint,
      ),
    tracked: async () =>
      checkpointIdentities(await this.read(), this.source.now()),
    reconcile: async (input: Input<'reconcile'>) =>
      this.service.reconcileCategories(input),
    categoryPending: async ({ limit }: Input<'categoryPending'>) =>
      this.service.categoryPending(limit),
    markCategorySent: async (input: Input<'markCategorySent'>) =>
      this.service.markCategorySent(input.accountId, input.operationIds),
    categoryReceipts: async (input: Input<'categoryReceipts'>) =>
      this.service.acceptCategoryReceipts(input.accountId, input.receipts),
    noteCategoryQuery: async (input: Input<'noteCategoryQuery'>) =>
      this.service.noteCategoryQuery(input.accountId, input.operationIds),
    parkCategory: async (input: Input<'parkCategory'>) =>
      this.service.parkCategory(input.accountId, input.operationIds),
  }
}
