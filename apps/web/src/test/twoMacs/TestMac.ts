/**
 * CoreLive for Mac without its windows, for the tests of two Macs.
 *
 * Test support. The files, the commands, the sync loop and the requests are those of the app. Only the
 * thread between the loop and the files is left out, and {@link Connection} can lose or hold an answer.
 *
 * @module test/twoMacs/TestMac
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DEVICE_ARCHIVE_FILE_NAME,
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  validateWorkspaceChange,
  WorkspaceArchiveSchema,
  type OfflineWorkspace,
  type WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { AtomicWorkspaceFile } from '../../../../desktop/electron/offline/AtomicWorkspaceFile'
import { createSyncTransport } from '../../../../desktop/electron/offline/createSyncTransport'
import { buildDeviceWorkspace } from '../../../../desktop/electron/offline/deviceWorkspaceFixture'
import { buildSyncDetails } from '../../../../desktop/electron/offline/syncDetails'
import {
  SyncLoop,
  type SyncAccountContext,
} from '../../../../desktop/electron/offline/SyncLoop'
import type { WorkspaceWorkerCalls } from '../../../../desktop/electron/offline/workspace-worker-protocol'
import { checkpointIdentities } from '../../../../desktop/electron/offline/workspaceCounts'
import { WorkspaceService } from '../../../../desktop/electron/offline/WorkspaceService'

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

/** Without the ids that a command always gets: tests name what a person does. */
type Act<Command> = Command extends unknown ? Omit<Command, 'commandId'> : never

type Input<Type extends keyof WorkspaceWorkerCalls> =
  WorkspaceWorkerCalls[Type]['input']

export class TestMac {
  connection: Connection = 'online'
  /** How many requests have asked the server to change something. */
  changeRequests = 0
  readonly service: WorkspaceService

  private constructor(
    private readonly person: Person,
    private readonly directory: string,
  ) {
    const files = { directory, ownerId: DEVICE_OWNER_ID }
    this.service = new WorkspaceService(
      new AtomicWorkspaceFile({
        ...files,
        fileName: DEVICE_WORKSPACE_FILE_NAME,
        parse: OfflineWorkspaceSchema.parse,
        validateChange: validateWorkspaceChange,
      }),
      Date.now,
      randomUUID,
      new AtomicWorkspaceFile({
        ...files,
        fileName: DEVICE_ARCHIVE_FILE_NAME,
        parse: WorkspaceArchiveSchema.parse,
      }),
    )
  }

  /** A new Mac of this person, with one empty note.
   * @example const mac = await TestMac.unpack(person)
   */
  static async unpack(person: Person): Promise<TestMac> {
    const mac = new TestMac(
      person,
      await mkdtemp(join(tmpdir(), 'corelive-two-macs-')),
    )
    await mac.service.file.initialize(buildDeviceWorkspace())
    return mac
  }

  /** Quits CoreLive and opens it again with the same files. */
  restart(): TestMac {
    return new TestMac(this.person, this.directory)
  }

  async throwAway(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true })
  }

  async read(): Promise<OfflineWorkspace> {
    return this.service.file.read()
  }

  async act(command: Act<WorkspaceCommand>): Promise<OfflineWorkspace> {
    return this.service.execute({ ...command, commandId: randomUUID() })
  }

  private async categoryId(name: string): Promise<string> {
    const { categories } = await this.read()
    const category = categories.find(
      (entry) => entry.name === name && !entry.removed && !entry.historical,
    )
    if (!category) throw new Error(`This Mac has no category ${name}`)
    return category.id
  }

  /** Writes a line at the end of a note.
   * @returns The id of its row.
   */
  async write(text: string, category = 'General'): Promise<string> {
    const categoryId = await this.categoryId(category)
    const before = (await this.read()).drafts[categoryId]!
    const rowId = randomUUID()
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
    const rowId = await this.write(title, category)
    const categoryId = await this.categoryId(category)
    const completionId = randomUUID()
    await this.act({
      type: 'complete',
      categoryId,
      baseRevision: (await this.read()).drafts[categoryId]!.revision,
      rowId,
      completionId,
      completedAt: Date.now() - 1,
      timezone: 'Asia/Tokyo',
    })
    return completionId
  }

  async createCategory(name: string, inside?: string): Promise<void> {
    await this.act({
      type: 'categoryCreate',
      categoryId: randomUUID(),
      name,
      color: 'green',
      parentId: inside === undefined ? null : await this.categoryId(inside),
    })
  }

  async renameCategory(name: string, to: string): Promise<void> {
    await this.act({
      type: 'categoryRename',
      categoryId: await this.categoryId(name),
      name: to,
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

  /** What "Sync details" lists in Settings. */
  async syncDetails() {
    return buildSyncDetails(await this.read())
  }

  /** The person presses "Try again" in "Sync details" for each category that the server did not take. */
  async tryAgain(): Promise<void> {
    for (const { id, type } of (await this.syncDetails()).rows)
      if (type === 'digest-mismatch')
        await this.act({
          type: 'syncDetailAction',
          rowId: id,
          action: 'try-again',
        })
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
    if (isChange) this.changeRequests++
    if (
      this.connection === 'offline' ||
      (isChange && this.connection === 'changes get lost')
    )
      throw new TypeError('Failed to fetch')
    const response = await this.person.answer(request)
    if (isChange && this.connection === 'answers get lost')
      throw new TypeError('Failed to fetch')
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
    tracked: async () => checkpointIdentities(await this.read(), Date.now()),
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
