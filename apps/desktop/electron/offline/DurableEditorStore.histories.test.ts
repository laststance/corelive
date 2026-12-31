/**
 * @fileoverview Random histories of a person who writes, finishes, takes back and goes on, with a real worker, files on
 * the disk and an account that syncs meanwhile. After each step the note, the records of this Mac and, at the end, the
 * records of the account have to say the same.
 *
 * Value: protects=every character and every finished line; fails_when=Command+Z or Shift+Command+Z gives another text than
 * the one of that moment, a finished line has no record or two, or a restart, another note, an agent or a sync changes any
 * of it; no_claim=the keys, see line-marks.test.ts, "Clear finished lines", and letters that land in a line in the same
 * instant in which it is being saved.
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
import { keepLineMarks, lineMarkAt } from '@corelive/live-editor/line-marks'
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
  '- [x',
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
    /** Presses Command+Z.
     * @returns Whether it meant a line. Else the browser takes typing back.
     */
    undo: async (): Promise<boolean> => {
      if (!store.hasLineStep()) return false
      await store.inTurn(async () => {
        const step = store.lastStep()
        if (step?.kind === 'finish') await store.undo(step.line.id)
        else if (step) await store.undoOpen(step)
      })
      return true
    },
    redo: async (): Promise<boolean> => {
      const isForLine = store.redoStep()
      await store.inTurn(async () => undefined)
      return isForLine
    },
    /** An agent adds a line to a note. */
    append: async (categoryId: string, title: string): Promise<void> => {
      const { view } = await worker.call('appendTask', {
        operationId: randomUUID(),
        categoryId,
        title,
        accountId: ACCOUNT,
      })
      publish(view)
    },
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

/** What Command+Z can take back, as a person expects it: lines that were finished or opened since the last typing, or
 * else the typing since the text last changed by itself. */
class Expected {
  private past: { note: number; finished: 1 | -1; before: string }[] = []
  private future: { note: number; finished: 1 | -1; after: string }[] = []
  private typedOver: {
    note: number
    text: string
    past: { note: number; finished: 1 | -1; before: string }[]
    isExact: boolean
  } | null = null
  private typed: string[] = []
  private untyped: string[] = []
  /** Opening and an agent can leave other spaces or lines behind than the ones that were there. */
  private isExact = true

  type(note: number, before: string): void {
    this.typed.push(before)
    this.untyped = []
    this.leaveLines(note, before, null)
  }

  /** @param after - The text of a step of the browser. Without typing, Command+Z goes on with the line. */
  private leaveLines(note: number, before: string, after: string | null): void {
    const { past, isExact } = this
    if (past.length > 0) this.typedOver = { note, text: before, past, isExact }
    const isBack =
      this.typed.length === 0 &&
      this.typedOver?.note === note &&
      this.typedOver.text === after
    this.past = isBack ? this.typedOver!.past : []
    this.isExact = isBack ? this.typedOver!.isExact : true
    this.future = []
  }

  /** The text changed, and nobody typed it. */
  forgetTyping(): void {
    this.typed = []
    this.untyped = []
  }

  changeByAgent(): void {
    this.forgetTyping()
    this.isExact = false
  }

  /** @param finished - 1 for a finished line, -1 for an opened one. */
  line(note: number, finished: 1 | -1, before: string): void {
    this.past.push({ note, finished, before })
    this.future = []
    this.isExact &&= finished === 1
    if (finished === 1) this.typedOver = null
    this.forgetTyping()
  }

  /** Takes one step back.
   * @returns The text of the typing, or how many lines it finishes; null when nothing is left.
   */
  back(note: number, now: string): Step | null {
    const step = this.past.filter((each) => each.note === note).at(-1)
    if (step) {
      this.past.splice(this.past.indexOf(step), 1)
      this.future.push({ note, finished: step.finished, after: now })
      this.forgetTyping()
      return {
        finished: -step.finished,
        text: this.isExact ? step.before : null,
      }
    }
    const typed = this.typed.pop()
    if (typed === undefined) return null
    this.leaveLines(note, now, typed)
    this.untyped.push(now)
    return { finished: 0, text: typed }
  }

  /** Does the last step again that was taken back. */
  forward(note: number, now: string): Step | null {
    const step = this.future.at(-1)
    if (step?.note === note) {
      this.future.pop()
      this.past.push({ note, finished: step.finished, before: now })
      this.forgetTyping()
      return { finished: step.finished, text: this.isExact ? step.after : null }
    }
    const typed = this.untyped.pop()
    if (typed === undefined) return null
    this.leaveLines(note, now, typed)
    this.typed.push(now)
    return { finished: 0, text: typed }
  }
}
/** What a press has to do: the lines it finishes, and the text when it is known to the last space. */
type Step = { finished: number; text: string | null }

/** The words of a note, without its check marks and the spaces that finishing takes away. */
const wordsOf = (text: string): string =>
  text.replace(/^[^\S\n]*(- \[[ x]\][^\S\n]+)+/gm, '').replace(/[^\S\n]+/g, '')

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
    let expected = new Expected()
    const texts = [mac.text(), 'Reading']
    const did: string[] = []
    let finishedCount = 0
    let agentCount = 0

    /** Presses Command+Z or Shift+Command+Z. */
    const press = async (key: 'undo' | 'redo'): Promise<void> => {
      const before = mac.text()
      const step =
        key === 'undo'
          ? expected.back(note, before)
          : expected.forward(note, before)
      const isForLine = await mac[key]()
      // The browser writes the text of the typing.
      if (!isForLine && step?.finished === 0)
        mac.store.editBack(step.text!, key === 'undo' ? -1 : 1)
      expect(isForLine).toBe(step !== null && step.finished !== 0)
      finishedCount += step?.finished ?? 0
      const text = step?.text ?? null
      if (text !== null) expect(mac.text()).toBe(text)
      else expect(wordsOf(mac.text())).toBe(wordsOf(before))
    }

    /** One press or a few words. */
    const step = async (): Promise<void> => {
      const before = mac.text()
      const chosen = random(before.length + 1)
      // The caret never stands inside a mark.
      const mark = lineMarkAt(before, chosen)
      const place =
        mark && chosen >= mark.start && chosen < mark.end ? mark.end : chosen
      const caret = { start: place, end: place, direction: 'none' as const }
      const { store } = mac
      const kind = random(13)
      did.push(`${kind} at ${place} in ${JSON.stringify(before)}`)
      if (kind <= 2) {
        store.setSelection(caret)
        const piece = PIECES[random(PIECES.length)]!
        const after = before.slice(0, place) + piece + before.slice(place)
        store.edit(after, caret)
        expect(mac.text()).toBe(after)
        expected.type(note, before)
      } else if (kind === 3) {
        const to = Math.min(before.length, place + 1 + random(12))
        store.setSelection(caret)
        const { start, end, kept } = keepLineMarks(before, place, to, 'delete')
        if (kept !== '') return
        const after = before.slice(0, start) + before.slice(end)
        store.edit(after, { start, end })
        expect(mac.text()).toBe(after)
        if (after !== before) expected.type(note, before)
      } else if (kind <= 5) {
        store.setSelection(caret)
        // Sometimes the account gets lines in the same moment, or the person writes on below.
        const sending =
          random(3) === 0 ? mac.sync(account, random(3) === 0) : null
        const finishing = store.completeAt(place)
        const isWritingOn = random(3) === 0
        const written = isWritingOn ? `${before}\nNext` : before
        if (isWritingOn) {
          const { length } = before
          store.edit(written, { start: length, end: length })
          expected.type(note, before)
        }
        const isFinished = await finishing
        await sending
        expect(wordsOf(mac.text())).toBe(wordsOf(written))
        if (isFinished) finishedCount++
        if (mac.text() !== written) expected.forgetTyping()
        if (isFinished && !isWritingOn) expected.line(note, 1, before)
      } else if (kind === 6) {
        const row = before.slice(before.lastIndexOf('\n', place - 1) + 1)
        // A check mark without words opens nothing.
        if (store.completionAt(place) && !/^\s*- \[x\]\s*(\n|$)/.test(row)) {
          await mac.open(place)
          expect(wordsOf(mac.text())).toBe(wordsOf(before))
          expect(mac.text()).not.toBe(before)
          finishedCount--
          expected.line(note, -1, before)
        }
      } else if (kind <= 9) await press(kind === 9 ? 'redo' : 'undo')
      else if (kind === 10) {
        texts[note] = before
        note = 1 - note
        await mac.select(NOTES[note]!)
        expect(mac.text()).toBe(texts[note])
        expected.forgetTyping()
      } else if (kind === 11) {
        // Another line can be added while the last one is still being finished.
        const title = `Agent ${++agentCount}`
        await mac.append(NOTES[note]!, title)
        await mac.save()
        expect(wordsOf(mac.text()).split('\n')).toContain(wordsOf(title))
        expect(wordsOf(mac.text()).replace(wordsOf(`\n${title}`), '')).toBe(
          wordsOf(before),
        )
        expected.changeByAgent()
      } else if (random(4) === 0) {
        await mac.save()
        await mac.quit()
        // eslint-disable-next-line require-atomic-updates -- the steps of one history wait for each other
        mac = await start(directory)
        expect(mac.text()).toBe(before)
        expected = new Expected()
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
      for (const { completionId, text } of [...rows, ...others]) {
        if (!/^\s*- \[x\] /.test(text)) continue
        const words = text.trim().slice('- [x]'.length).trim()
        // Nobody types a check mark here, so each one has its record.
        expect(completionId, text).toBeDefined()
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
