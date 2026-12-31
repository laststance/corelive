/**
 * @fileoverview Random histories of a person who writes, finishes, takes back and goes on, with a real worker, files on
 * the disk and an account that syncs meanwhile. After each step the note, the records of this Mac and, at the end, the
 * records of the account have to say the same.
 *
 * Value: protects=every character and every finished line; fails_when=Command+Z or Shift+Command+Z gives another text than
 * the one of that moment, a finished line has no record or two, or a restart, another note or a sync changes any of it;
 * no_claim=the keys, see line-marks.test.ts, and letters that land in a line in the same instant in which it is being saved.
 *
 * `HISTORIES=500 pnpm exec vitest run --config vitest.config.electron.ts electron/offline/DurableEditorStore.histories.test.ts`
 * tries more of them, and `FROM=7` begins at another one. A failure names its history, so that it can be repeated.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { expect, test } from 'vitest'

import { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'

import {
  categoryUuid,
  initializeDeviceWorkspace,
} from './deviceWorkspaceFixture'
import type { WorkspaceWorkerCalls } from './workspace-worker-protocol'
import {
  WorkspaceWorkerClient,
  WorkspaceWorkerError,
} from './WorkspaceWorkerClient'

const ACCOUNT = 'account-a'
const NOTES = [categoryUuid(1), categoryUuid(2)] as const
const STEPS = 40
const FIRST = Number(process.env.FROM ?? 1)
const HISTORIES = Array.from(
  { length: Number(process.env.HISTORIES ?? 8) },
  (_, index) => FIRST + index,
)
/** What a person writes at once. None is a single letter, because those become one step together. */
const PIECES = [
  'Tea',
  ' and milk',
  '\n',
  '\nCall Ada',
  'Pay the rent\n',
  '- [ ] Box',
  '  ',
  '買う',
  '🌱\n🌱',
  '- [x] typed',
]

/** The numbers of one history, always the same for the same one.
 * @example const random = numbersOf(7); random(3) // => 0, 1 or 2
 */
function numbersOf(history: number): (below: number) => number {
  let state = history * 7919 + 1
  return (below) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
}

/** The finished lines of an account, as CoreLive Dashboard would have them. */
class Account {
  readonly records = new Map<string, { title: string; isCancelled: boolean }>()
  private readonly receipts = new Map<string, object>()

  /** Applies what a Mac sends, each operation once, and answers it.
   * @example const receipts = account.apply(entries)
   */
  apply(entries: WorkspaceWorkerCalls['markSentBatch']['output']): object[] {
    return entries.map(({ operation, wire }) => {
      const known = this.receipts.get(operation.operationId)
      if (known) return known
      const isCancelled = operation.kind === 'cancel'
      this.records.set(operation.completionId, {
        title: operation.title,
        isCancelled,
      })
      const receipt = {
        operationId: operation.operationId,
        completionId: operation.completionId,
        revision: operation.revision,
        status: 'applied',
        projection: {
          completionId: operation.completionId,
          revision: operation.revision,
          cancelled: isCancelled,
          categoryId: wire?.categoryId ?? 1,
          title: operation.title,
          completedAt: operation.completedAt,
        },
      }
      this.receipts.set(operation.operationId, receipt)
      return receipt
    })
  }
}

/** Starts CoreLive on the files of a folder: the storage worker, and the note of LiveEditor.
 * @example const mac = await start(directory)
 */
async function start(directory: string) {
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: 'device',
    script: new URL('./workspace-worker.ts', import.meta.url),
    execArgv: ['--import', 'tsx'],
  })
  const sync: OfflineSyncStatus = {
    state: 'synced',
    waitingCount: 0,
    lastSyncedAt: null,
    boundEmail: 'ada@example.com',
  }
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 0,
    sync,
    workspace: await worker.call('open', null),
  }
  const listeners = new Set<(next: OfflineEditorSnapshot) => void>()
  const publish = (workspace: WorkspaceWorkerCalls['open']['output']): void => {
    snapshot = { phase: 'ready', generation: 0, sync, workspace }
    for (const listener of listeners) listener(snapshot)
  }
  const host = {
    version: 1,
    snapshot: async () => snapshot,
    command: async (generation, command) => {
      try {
        const { writtenDraft, ...workspace } = await worker.call(
          'command',
          command,
        )
        publish(workspace)
        const { revision } = workspace
        return { ok: true, generation, revision, workspace, writtenDraft }
      } catch (error) {
        if (error instanceof WorkspaceWorkerError)
          return { ok: false, reason: error.reason }
        throw error
      }
    },
    draft: async (_generation, categoryId) =>
      worker.call('draft', { categoryId }),
    undoHistory: async (_generation, offset, limit, search) =>
      worker.call('undoHistory', { offset, limit, search }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onFlush: () => () => undefined,
    onShown: () => () => undefined,
  } satisfies Partial<OfflineEditorAPI>
  const store = new DurableEditorStore(host as unknown as OfflineEditorAPI)
  await store.connect()
  return {
    store,
    text: (): string => store.getSnapshot().text,
    /** Presses Command+Z. */
    undo: async (): Promise<void> =>
      store.inTurn(async () => {
        const step = store.lastStep()
        if (step?.kind === 'finish') await store.undo(step.line.id)
        else if (step) await store.takeBack(step)
      }),
    redo: async (): Promise<void> => store.inTurn(async () => store.redoStep()),
    /** Presses the check mark of the line at a place. */
    open: async (place: number): Promise<void> => {
      const found = store.finishedLineAt(place)
      await store.inTurn(async () => {
        const line = await found
        if (line) await store.undo(line.id, line)
      })
    },
    select: async (categoryId: string): Promise<boolean> =>
      store.command({ type: 'select', commandId: randomUUID(), categoryId }),
    /** Sends what waits. A lost answer is asked for again the next time. */
    sync: async (account: Account, isLost: boolean): Promise<number> => {
      const entries = await worker.call('markSentBatch', {
        accountId: ACCOUNT,
        limit: 50,
      })
      const receipts = account.apply(entries)
      if (receipts.length > 0 && !isLost)
        publish(await worker.call('receipts', { accountId: ACCOUNT, receipts }))
      return receipts.length
    },
    /** All finished lines of this Mac, by their record. */
    finished: async (): Promise<Map<string, string>> =>
      new Map(
        (
          await worker.call('undoHistory', { offset: 0, limit: 1000 })
        ).completions.map(({ id, title }) => [id, title]),
      ),
    saved: async (categoryId: string) =>
      (await worker.call('draft', { categoryId })).draft.rows,
    save: async (): Promise<void> => {
      expect(await store.flush()).toBe(true)
      await store.settleCorrections()
    },
    quit: async (): Promise<void> => {
      store.disconnect()
      await worker.close()
    },
  }
}
type Mac = Awaited<ReturnType<typeof start>>

/** What a note looked like after each step, and how many lines each step finished, to compare with. */
class Diary {
  private pages: { text: string; finished: number }[]
  private now = 0

  constructor(text: string) {
    this.pages = [{ text, finished: 0 }]
  }

  get text(): string {
    return this.pages[this.now]!.text
  }

  /** Writes a step down.
   * @param finished - 1 for a finished line, -1 for an opened one.
   */
  add(text: string, finished = 0): void {
    if (text === this.text) return
    this.pages.splice(this.now + 1)
    this.pages.push({ text, finished })
    this.now++
  }

  /** Deleting went on in the step before. */
  change(text: string): void {
    if (text === this.text) return
    this.pages.splice(this.now + 1)
    this.pages[this.now]!.text = text
  }

  /** Turns one page, or none at the first and at the last one.
   * @returns How many lines this finishes.
   */
  turn(by: -1 | 1): number {
    const from = this.pages[this.now]!
    const to = this.pages[this.now + by]
    if (!to) return 0
    this.now += by
    return by === 1 ? to.finished : -from.finished
  }

  /** CoreLive starts anew, so only the text is left. */
  restart(): void {
    this.pages = [{ text: this.text, finished: 0 }]
    this.now = 0
  }
}

/** The words of a note, without its check marks and the spaces that finishing takes away. */
const wordsOf = (text: string): string =>
  text.replace(/^[^\S\n]*- \[[ x]\] /gm, '').replace(/[^\S\n]+/g, '')

test.each(HISTORIES)(
  'history %i keeps every character and every finished line',
  async (history) => {
    // Arrange
    const random = numbersOf(history)
    const directory = await mkdtemp(join(tmpdir(), 'corelive-histories-'))
    await initializeDeviceWorkspace(directory, {
      categoryCount: 2,
      notes: { 1: 'One\n- [ ] Two\n  Three  \n\nFour', 2: 'Reading' },
      boundAccountId: ACCOUNT,
      settings: { liveEditorClearOnComplete: false },
    })
    const account = new Account()
    let mac: Mac = await start(directory)
    let note = 0
    const diaries = [new Diary(mac.text()), new Diary('Reading')]
    const did: string[] = []
    let finishedCount = 0

    /** One press or a few words. */
    const step = async (): Promise<void> => {
      const before = mac.text()
      const place = random(before.length + 1)
      const caret = { start: place, end: place, direction: 'none' as const }
      const { store } = mac
      const diary = diaries[note]!
      const kind = random(12)
      did.push(`${kind} at ${place} in ${JSON.stringify(before)}`)
      if (kind <= 2) {
        store.setSelection(caret)
        const piece = PIECES[random(PIECES.length)]!
        const after = before.slice(0, place) + piece + before.slice(place)
        store.edit(after, caret)
        expect(mac.text()).toBe(after)
        diary.add(after)
      } else if (kind === 3) {
        const end = Math.min(before.length, place + 1 + random(12))
        store.setSelection(caret)
        const last = store.lastStep()
        const after = before.slice(0, place) + before.slice(end)
        store.edit(after, { start: place, end })
        expect(mac.text()).toBe(after)
        if (last && last === store.lastStep()) diary.change(mac.text())
        else diary.add(mac.text())
      } else if (kind <= 5) {
        store.setSelection(caret)
        // Sometimes the account gets lines in the same moment.
        const sending =
          random(3) === 0 ? mac.sync(account, random(3) === 0) : null
        await store.completeAt(place)
        await sending
        expect(wordsOf(mac.text())).toBe(wordsOf(before))
        if (mac.text() !== before) finishedCount++
        diary.add(mac.text(), 1)
      } else if (kind === 6) {
        const row = before.slice(before.lastIndexOf('\n', place - 1) + 1)
        // A check mark without words opens nothing.
        if (store.completionAt(place) && !/^\s*- \[x\]\s*(\n|$)/.test(row)) {
          await mac.open(place)
          expect(wordsOf(mac.text())).toBe(wordsOf(before))
          expect(mac.text()).not.toBe(before)
          finishedCount--
          diary.add(mac.text(), -1)
        }
      } else if (kind <= 9) {
        const [press, by] =
          kind === 9 ? ([mac.redo, 1] as const) : ([mac.undo, -1] as const)
        // One press, or two that do not wait for each other.
        const presses = 1 + random(2)
        await Promise.all(Array.from({ length: presses }, press))
        for (let count = 0; count < presses; count++)
          finishedCount += diary.turn(by)
        expect(mac.text()).toBe(diary.text)
      } else if (kind === 10) {
        note = 1 - note
        await mac.select(NOTES[note]!)
        expect(mac.text()).toBe(diaries[note]!.text)
      } else if (random(4) === 0) {
        await mac.save()
        await mac.quit()
        // eslint-disable-next-line require-atomic-updates -- the steps of one history wait for each other
        mac = await start(directory)
        expect(mac.text()).toBe(before)
        diaries[0]!.restart()
        diaries[1]!.restart()
      } else await mac.sync(account, random(3) === 0)
    }

    /** Compares the note, the disk and the records. */
    const compare = async (): Promise<void> => {
      await mac.save()
      const finished = await mac.finished()
      expect(finished.size).toBe(finishedCount)
      const rows = await mac.saved(NOTES[note]!)
      expect(rows.map(({ text }) => text).join('\n')).toBe(mac.text())
      const others = await mac.saved(NOTES[1 - note]!)
      const named = [...rows, ...others].filter((row) => row.completionId)
      expect(new Set(named.map((row) => row.completionId)).size).toBe(
        named.length,
      )
      for (const { completionId, text } of named) {
        const words = text.trim().slice('- [x]'.length).trim()
        expect(finished.has(completionId!)).toBe(true)
        if (words !== '') expect(finished.get(completionId!)).toBe(words)
      }
      expect(mac.store.getSnapshot().error).toBeNull()
    }

    try {
      // Act / Assert
      for (let index = 0; index < STEPS; index++) {
        await step()
        if (index % 5 === 4) await compare()
      }
      await compare()
      while ((await mac.sync(account, false)) > 0);
      const live = [...account.records]
        .filter(([, { isCancelled }]) => !isCancelled)
        .map(([id, { title }]) => [id, title] as const)
      expect(new Map(live)).toEqual(await mac.finished())
    } catch (error) {
      if (error instanceof Error)
        error.message = `${error.message}\nHistory ${history}:\n${did.join('\n')}`
      throw error
    } finally {
      await mac.quit()
      await rm(directory, { recursive: true })
    }
  },
  60_000,
)
