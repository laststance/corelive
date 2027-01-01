/**
 * @fileoverview Random histories of a person who writes, finishes, corrects, takes back and goes on, with a real worker,
 * files on the disk, answers that come late, an agent that writes into the same note and an account that syncs meanwhile.
 *
 * A second note, {@link Paper}, follows the rules of 0.34.0 in the plainest way, and after each step LiveEditor, the disk
 * and the records have to say what it says. The only rule more is the one for a correction: letters inside the words of
 * one finished line give its own record the new words.
 *
 * Value: protects=every character, every finished line and its time; fails_when=an answer, an agent or a key puts a mark,
 * a record or words where nobody did, or takes them away; no_claim=the steps of the browser and the hidden marks, see
 * line-marks.test.ts, and "Clear finished lines", see DurableEditorStore.test.ts.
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
  OfflineCommandResult,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { keepLineMarks, lineMarkAt } from '@corelive/live-editor/line-marks'
import { expect, test, vi } from 'vitest'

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
/** What a person writes at once. */
const PIECES = [
  'Tea',
  ' and milk',
  '\n',
  '\nCall Ada',
  'Pay the rent\n',
  '- [ ] Box',
  '- [x] Typed',
  '  ',
  '買う',
  '🌱\n🌱',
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
  const apply = async (
    generation: number,
    command: WorkspaceCommand,
  ): Promise<OfflineCommandResult> => {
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
  }
  let late: Promise<void> = Promise.resolve()
  const host = {
    version: 1,
    snapshot: async () => snapshot,
    command: async (generation, command) => {
      // Main saves first, tells everybody, and then answers. The answer can be late.
      const answer = await apply(generation, command)
      await late
      return answer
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
    /** Keeps all answers back from now on.
     * @returns Lets them come.
     */
    holdAnswers: (): (() => void) => {
      let release = (): void => undefined
      late = new Promise((done) => (release = done))
      return release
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
    /** An agent writes other words into a row. */
    rewrite: async (
      categoryId: string,
      index: number,
      text: string,
    ): Promise<void> => {
      const { draft } = await worker.call('draft', { categoryId })
      const { writtenDraft: _written, ...workspace } = await worker.call(
        'command',
        {
          type: 'save',
          commandId: randomUUID(),
          categoryId,
          baseRevision: draft.revision,
          rows: draft.rows.map((row, place) =>
            place === index ? { ...row, text } : row,
          ),
        },
      )
      publish(workspace)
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
    finished: async (): Promise<Map<string, Finished>> =>
      new Map(
        (
          await worker.call('undoHistory', { offset: 0, limit: 1000 })
        ).completions.map(({ id, title, completedAt }) => [
          id,
          { title: title ?? '', completedAt },
        ]),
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

/** A finished line in the history. */
type Finished = { title: string; completedAt: number }
/** A row of the note on paper. Each change of its text makes another row of it. */
type PaperRow = { text: string; record?: string }

/** The words of a finished row, or null for any other one. */
const wordsOf = (text: string): string | null =>
  /^\s*- \[x\] (.*)$/.exec(text)?.[1]?.trim() ?? null
const startsWithBox = (words: string): boolean => /^- \[[ x]\] /.test(words)
/** All characters of a note without the spaces and the marks, which a finish may move. */
const lettersOf = (text: string): string => text.replace(/- \[[ x]\] |\s/g, '')

/** One note as it should be, by the rules of 0.34.0 and the one for a correction. */
class Paper {
  rows: PaperRow[]

  constructor(text: string) {
    this.rows = text.split('\n').map((row) => ({ text: row }))
  }

  get text(): string {
    return this.rows.map(({ text }) => text).join('\n')
  }

  /** Where a row starts. */
  startOf(index: number): number {
    return this.rows
      .slice(0, index)
      .reduce((sum, { text }) => sum + text.length + 1, 0)
  }

  /** The row at a place. */
  indexAt(place: number): number {
    return this.text.slice(0, place).split('\n').length - 1
  }

  /** Writes a text in the place of another one.
   * @returns The finished row whose words this corrects.
   */
  write(start: number, end: number, inserted: string): PaperRow | null {
    const old = this.rows.map((row, index) => {
      const from = this.startOf(index)
      return { row, from, to: from + row.text.length }
    })
    const next = this.text.slice(0, start) + inserted + this.text.slice(end)
    const moved = next.length - this.text.length
    let place = 0
    let corrected: PaperRow | null = null
    this.rows = next.split('\n').map((text) => {
      const from = place
      place += text.length + 1
      // A row stays itself when nothing of it changed, and it is still a whole row.
      const same = old.find(
        (each) =>
          (each.to <= start && each.from === from && each.row.text === text) ||
          (each.from >= end &&
            each.from + moved === from &&
            each.row.text === text),
      )
      if (same) return same.row
      const own = old.find(
        (each) => each.row.record && each.from === from && end <= each.to,
      )
      const isInWords =
        own !== undefined &&
        !inserted.includes('\n') &&
        start >= own.from + own.row.text.indexOf('- [x] ') + 6
      const row: PaperRow = { text }
      if (isInWords) {
        row.record = own.row.record!
        corrected = row
      }
      return row
    })
    return corrected
  }
}

test.each(HISTORIES)(
  'history %i keeps every character, every finished line and its time',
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
    const papers = [new Paper(mac.text()), new Paper('Reading')]
    const records = new Map<string, Finished>()
    /** What each record may be called: the words that its own line had. */
    const names = new Map<string, Set<string>>()
    /** What Command+Z takes back, the newest at the end: the lines that were finished since the last typing. */
    let since: { record: string; note: number; raw: string }[] = []
    /** How many lines Shift+Command+Z would finish again. */
    let openedByKey = 0
    let caretRow: PaperRow | undefined
    const corrected = new Set<PaperRow>()
    /** A finish whose answer is late. */
    let waiting: {
      row: PaperRow
      words: string
      isTyped: boolean
      answer: () => Promise<boolean>
    } | null = null
    const did: string[] = []
    let agentCount = 0
    const paper = (): Paper => papers[note]!

    /** Moves the caret. A corrected line that it leaves gives its record the new words. */
    const moveCaret = async (place: number): Promise<void> => {
      mac.store.setSelection({ start: place, end: place, direction: 'none' })
      caretRow = paper().rows[paper().indexAt(place)]
      if (waiting) return
      await mac.store.settleCorrections(true)
      for (const row of corrected) if (row !== caretRow) settle(row)
    }
    const settle = (row: PaperRow): void => {
      corrected.delete(row)
      const words = wordsOf(row.text)
      const record = row.record && records.get(row.record)
      const isThere = papers.some(({ rows }) => rows.includes(row))
      if (!record || !isThere || !words || startsWithBox(words)) return
      record.title = words
    }

    /** Writes like a person, and on the paper. */
    const write = (start: number, end: number, inserted: string): void => {
      const before = mac.text()
      const after = before.slice(0, start) + inserted + before.slice(end)
      if (after === before) return
      mac.store.edit(after, { start, end })
      const row = paper().write(start, end, inserted)
      if (row) {
        corrected.add(row)
        names.get(row.record!)!.add(wordsOf(row.text) ?? '')
      }
      since = []
      openedByKey = 0
      if (waiting) waiting.isTyped = true
      expect(mac.text()).toBe(paper().text)
    }

    /** Reads what main made of the note, where it may choose the place or the spaces. */
    const readAgain = (changed: PaperRow | null): void => {
      const texts = mac.text().split('\n')
      const left = paper().rows.filter((row) => row !== changed)
      let place = 0
      paper().rows = texts.map((text) => {
        const start = place
        place += text.length + 1
        const record = mac.store.completionAt(start)
        const known = left.findIndex(
          (row) => row.text === text && (row.record ?? null) === record,
        )
        if (known >= 0) return left.splice(known, 1)[0]!
        return { text, ...(record ? { record } : {}) }
      })
      // Every other line is as it was. An empty note is one empty row, which a line takes the place of.
      expect(left.filter(({ text }) => text !== '')).toEqual([])
    }

    /** The answer to a finish comes. */
    const answer = async (): Promise<void> => {
      if (!waiting) return
      const { row, words, isTyped, answer: wait } = waiting
      waiting = null
      const before = new Set((await mac.finished()).keys())
      const isFinished = await wait()
      const added = [...(await mac.finished())].filter(
        ([id]) => !records.has(id),
      )
      expect(added.length).toBe(isFinished ? 1 : 0)
      const [id, finished] = added[0] ?? []
      if (!id || !finished) return
      expect(before.size + (before.has(id) ? 0 : 1)).toBe(records.size + 1)
      expect(finished.title).toBe(words)
      records.set(id, { ...finished })
      names.set(id, new Set([words]))
      // A row that changed meanwhile is another line, as in 0.34.0.
      const index = paper().rows.indexOf(row)
      const raw = row.text
      if (index >= 0) {
        const mark = /^(\s*)- \[[ x]\] /.exec(raw)
        row.text = `${mark?.[1] ?? ''}- [x] ${words}`
        row.record = id
      }
      if (!isTyped) since.push({ record: id, note, raw })
      expect(mac.text()).toBe(paper().text)
    }

    /** One press, a few words, or something that somebody else does. */
    const step = async (): Promise<void> => {
      const before = mac.text()
      // Often in a finished line, because most can go wrong there.
      const finished = paper().rows.filter(({ record }) => record)
      const line = random(3) === 0 && finished[random(finished.length || 1)]
      const chosen = line
        ? paper().startOf(paper().rows.indexOf(line)) +
          random(line.text.length + 1)
        : random(before.length + 1)
      // The caret never stands inside a mark.
      const mark = lineMarkAt(before, chosen)
      const place =
        mark && chosen >= mark.start && chosen < mark.end ? mark.end : chosen
      const kind = random(waiting ? 8 : 15)
      did.push(
        `${kind} at ${place} in ${JSON.stringify(before)}${waiting ? ' (waiting)' : ''}`,
      )
      if (kind <= 2) {
        await moveCaret(place)
        write(place, place, PIECES[random(PIECES.length)]!)
      } else if (kind === 3) {
        const to = Math.min(before.length, place + 1 + random(12))
        await moveCaret(place)
        const { start, end, kept } = keepLineMarks(before, place, to, 'delete')
        if (kept === '') write(start, end, '')
      } else if (kind === 4) {
        // A few words in the place of others, or of a whole line with its mark.
        const row = paper().indexAt(place)
        const isWhole = random(2) === 0
        const from = isWhole ? paper().startOf(row) : place
        const to = isWhole
          ? from + paper().rows[row]!.text.length
          : Math.min(before.length, place + 1 + random(6))
        await moveCaret(from)
        write(from, to, PIECES[random(PIECES.length)]!)
      } else if (kind === 5) await moveCaret(place)
      else if (kind <= 7 && waiting) await answer()
      else if (kind <= 9) {
        const index = paper().indexAt(place)
        const row = paper().rows[index]!
        const words = /^\s*(?:- \[ \] )?(.*)$/.exec(row.text)![1]!.trim()
        await moveCaret(place)
        // Nothing is finished twice, and nothing without words.
        if (wordsOf(row.text) !== null || words === '') return
        if (/^\s*- \[[ x]\]$/.test(row.text)) return
        await mac.save()
        for (const each of [...corrected]) settle(each)
        const release = mac.holdAnswers()
        const finishing = mac.store.completeAt(place)
        // eslint-disable-next-line require-atomic-updates -- the steps of one history wait for each other
        waiting = {
          row,
          words,
          isTyped: false,
          answer: async () => {
            release()
            return finishing
          },
        }
        // Mostly the answer is there before the next key.
        if (random(2) === 0) await answer()
      } else if (kind === 10) {
        // The check mark of a line.
        const row = paper().rows[paper().indexAt(place)]!
        if (!row.record || !wordsOf(row.text)) return
        await mac.store.undo(row.record, true)
        for (const each of [...corrected]) settle(each)
        expect(lettersOf(mac.text())).toBe(lettersOf(before))
        since = since.filter(({ record }) => record !== row.record)
        records.delete(row.record)
        readAgain(row)
        // It is no step of the keys.
        if (openedByKey === 0) expect(mac.store.redoFinish()).toBe(false)
      } else if (kind === 11) {
        // Command+Z, and sometimes Shift+Command+Z after it.
        const line = mac.store.lastFinish()
        const expected = since.filter((each) => each.note === note).at(-1)
        expect(line?.id).toBe(expected?.record)
        if (!line || !expected) return
        const row = paper().rows.find(({ record }) => record === line.id)
        await mac.store.undo(line.id)
        since = since.filter((each) => each !== expected)
        const old = records.get(line.id)!
        records.delete(line.id)
        if (row) {
          // Nobody has typed since, so every space is back.
          row.text = expected.raw
          delete row.record
          expect(mac.text()).toBe(paper().text)
        } else readAgain(null)
        openedByKey++
        if (random(2) === 0) return
        openedByKey--
        expect(mac.store.redoFinish()).toBe(true)
        await vi.waitFor(async () =>
          expect((await mac.finished()).size).toBe(records.size + 1),
        )
        await mac.save()
        const [id, again] = [...(await mac.finished())].find(
          ([each]) => !records.has(each),
        )!
        expect(again).toEqual(old)
        records.set(id, { ...again })
        names.set(id, new Set([again.title]))
        since.push({ record: id, note, raw: expected.raw })
        const finished = paper().rows.find(({ text }) => text === expected.raw)
        readAgain(finished ?? null)
      } else if (kind === 12) {
        await mac.save()
        for (const each of [...corrected]) settle(each)
        note = 1 - note
        await mac.select(NOTES[note]!)
        expect(mac.text()).toBe(paper().text)
      } else if (kind === 13) {
        // An agent adds a line, or writes other words into one.
        const title = `Agent ${++agentCount}`
        // Sometimes the caret is still in a line that somebody corrects.
        expect(await mac.store.flush()).toBe(true)
        if (random(2) === 0) {
          await mac.save()
          for (const each of [...corrected]) settle(each)
          await mac.append(NOTES[note]!, title)
          const { rows } = paper()
          if (paper().text === '') rows.pop()
          rows.push({ text: `- [ ] ${title}` })
        } else {
          const index = random(paper().rows.length)
          await mac.rewrite(NOTES[note]!, index, title)
          paper().rows[index] = { text: title }
        }
        expect(mac.text()).toBe(paper().text)
      } else if (random(4) === 0) {
        await mac.save()
        for (const each of [...corrected]) settle(each)
        await mac.quit()
        // eslint-disable-next-line require-atomic-updates -- the steps of one history wait for each other
        mac = await start(directory)
        since = []
        openedByKey = 0
        expect(mac.text()).toBe(before)
      } else await mac.sync(account, random(3) === 0)
    }

    /** Compares the notes, the disk and the records with the paper. */
    const compare = async (): Promise<void> => {
      await answer()
      await mac.save()
      for (const row of [...corrected]) settle(row)
      const finished = await mac.finished()
      expect([...finished.keys()].sort()).toEqual([...records.keys()].sort())
      for (const [id, { title, completedAt }] of finished) {
        expect(names.get(id), title).toContain(title)
        expect(completedAt).toBe(records.get(id)!.completedAt)
        // Two corrections can overtake each other while an answer is late, and nothing else may differ.
        records.get(id)!.title = title
      }
      for (const [index, each] of papers.entries()) {
        const rows = await mac.saved(NOTES[index]!)
        expect(
          rows.map(({ text, completionId: record }) => [text, record]),
        ).toEqual(each.rows.map(({ text, record }) => [text, record]))
        for (const { text, record } of each.rows) {
          const words = wordsOf(text)
          if (record && words && !startsWithBox(words))
            expect(finished.get(record)?.title).toBe(words)
        }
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
      expect(new Map(live)).toEqual(
        new Map([...records].map(([id, { title }]) => [id, title])),
      )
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
