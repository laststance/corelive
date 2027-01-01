/**
 * @fileoverview Made-up histories of a person who writes in several notes and goes from one to another without
 * waiting (#453). A real storage thread saves, its answers come late, an agent writes, finishes, chooses and merges
 * categories meanwhile, the disk refuses to write or to read now and then, and the page dies and starts anew. Every
 * other history has "Clear finished lines" on, so that notes become empty.
 *
 * Every word is written once and has a number. Whatever happens, each word has to be there once, whole, in the note
 * that was open when it was typed, or in the one that took over its writing, or in a finished line of that category
 * that has left its note. Only a line of a note that went into another one a moment ago can stand there twice: once with
 * the letters that were not saved yet, and once with those that somebody typed into it in the other note meanwhile.
 *
 * Value: protects=every letter and the note it belongs to; fails_when=a late answer, a choice, an agent or a full disk
 * drops a letter, doubles it or puts it into another note, or window and disk do not agree in the end; no_claim=the
 * keys of the real page, see switching.test.ts, and the place inside a note.
 *
 * `HISTORIES=500 pnpm exec vitest run --config vitest.config.electron.ts electron/offline/DurableEditorStore.histories.test.ts`
 * tries more of them, and `FROM=7` begins at another one. A failure prints the steps of its history.
 */
import { randomUUID } from 'node:crypto'

import type {
  OfflineEditorSnapshot,
  UnsavedDraft,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test } from 'vitest'

import { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'

import { categoryUuid } from './deviceWorkspaceFixture'
import {
  closeFixtures,
  createFixture,
  LOCAL_ONLY_SYNC,
} from './durableEditorStoreTestkit'

const STEPS = 80
const FIRST = Number(process.env.FROM ?? 1)
const HISTORIES = Array.from(
  { length: Number(process.env.HISTORIES ?? 12) },
  (_, index) => FIRST + index,
)

afterEach(closeFixtures)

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

test.each(HISTORIES)(
  'history %i keeps every word in the note where it was typed',
  async (history) => {
    // Arrange
    const random = numbersOf(history)
    const fixture = await createFixture('One', history % 2 === 0, [], [], 3)
    const { worker, host } = fixture
    let { store } = fixture
    const did: string[] = []
    /** The categories that the lists show, and where the writing of a merged one is. */
    const live = [categoryUuid(1), categoryUuid(2), categoryUuid(3)]
    const merged = new Map<string, string>()
    const nowAt = (id: string): string => {
      const next = merged.get(id)
      return next ? nowAt(next) : id
    }
    const pick = (): string => live[random(live.length)]!
    /** Each word with the category whose note was open. */
    const words = new Map([
      ['One', categoryUuid(1)],
      ['Destination writing', categoryUuid(2)],
    ])
    /** Words of a merged note whose last letters were still unsaved when somebody opened the other one. */
    const mayStandTwice = new Set<string>()
    const waiting: Promise<unknown>[] = []
    const undone = new Set<string>()
    /** Lines that somebody has finished, perhaps without an answer yet. Nobody writes on in them. */
    const beingFinished = new Set<string>()
    let written = 0
    let open = 0
    let gate = Promise.resolve()
    let letIn = (): void => undefined

    // Main saves, tells everybody, and then answers. The answer can be late, and the disk can refuse the change.
    let refusals = 0
    /** What main keeps of refused saves for a page that starts anew. */
    let listed: UnsavedDraft[] = []
    const unsaved = new Map<
      string,
      Extract<WorkspaceCommand, { type: 'save' }>
    >()
    fixture.command.mockImplementation(async (generation, command) => {
      if (refusals > 0) {
        refusals--
        if (command.type === 'save') unsaved.set(command.categoryId, command)
        return { ok: false, reason: 'storage-failed' }
      }
      const answer = await fixture.apply(generation, command)
      if (command.type === 'save' && answer.ok)
        unsaved.delete(command.categoryId)
      // Like main: after a conflict, the page reads the note again and sends another save.
      else if (
        command.type === 'save' &&
        !answer.ok &&
        answer.reason !== 'revision-conflict'
      )
        unsaved.set(command.categoryId, command)
      await gate
      return answer
    })
    fixture.keepUnsaved.mockImplementation(async (_, drafts) => {
      unsaved.clear()
      listed = drafts
    })
    let refusedReads = 0
    const read = host.draft
    host.draft = async (generation, categoryId) => {
      if (refusedReads-- > 0) throw new Error('The disk refuses to read')
      return read(generation, categoryId)
    }
    let isTooLate = false
    fixture.draftNow.mockImplementation((_, categoryId) =>
      isTooLate ? null : (fixture.known.get(nowAt(categoryId)) ?? null),
    )
    /** Main knows what it has just done. Sometimes a page asks while that still waits behind something else. */
    const tellMain = async (categoryId: string): Promise<void> => {
      if (random(4) === 0) return
      const record = await worker.call('draft', { categoryId })
      fixture.known.set(record.categoryId, record)
    }
    const meanwhile = async (command: WorkspaceCommand): Promise<void> => {
      const { writtenDraft: _, ...workspace } = await worker.call(
        'command',
        command,
      )
      fixture.publish({
        phase: 'ready',
        generation: 0,
        sync: LOCAL_ONLY_SYNC,
        workspace,
      })
      if ('categoryId' in command) await tellMain(command.categoryId)
    }
    /** The same for an agent that read the note before. It is refused when somebody has changed the note since. */
    const tryMeanwhile = async (command: WorkspaceCommand): Promise<boolean> =>
      meanwhile(command).then(
        () => true,
        (error: unknown) => {
          did.push(`  refused: ${String(error)}`)
          return false
        },
      )
    const openNote = (): string => {
      const { main } = store.getSnapshot()
      if (main.phase !== 'ready') throw new Error('No note is open')
      return main.workspace.selectedCategoryId
    }

    const lineAt = (caret: number): string => {
      const { text } = store.getSnapshot()
      const from = text.lastIndexOf('\n', caret - 1) + 1
      return text.slice(caret === 0 ? 0 : from).split('\n')[0]!
    }
    /** Starts a new line behind a finished one, as LiveEditor does, see `leaveFinishedLine`. Whoever changes a line while
     * it is being finished keeps the words, and the record has them too. */
    const leaveFinishedLine = (): void => {
      const { text: note } = store.getSnapshot()
      const { start } = store.getSelection()
      const line = lineAt(start)
      if (!line.startsWith('- [x] ') && !beingFinished.has(line)) return
      const next = note.indexOf('\n', start)
      const end = next < 0 ? note.length : next
      store.setSelection({ start: end, end, direction: 'none' })
      breakLine()
    }
    /** Types a word letter by letter where the caret is, sometimes with a wrong letter that Backspace takes away. */
    const write = (): void => {
      leaveFinishedLine()
      const word = `word${written++}.`
      const typed = random(3) === 0 ? [...'q', '', ...word] : [...word]
      for (const letter of typed) {
        const { text } = store.getSnapshot()
        const { start, end } = store.getSelection()
        const from = letter === '' ? start - 1 : start
        store.edit(text.slice(0, from) + letter + text.slice(end), {
          start,
          end,
        })
        const caret = from + letter.length
        store.setSelection({ start: caret, end: caret, direction: 'none' })
      }
      words.set(word, openNote())
      did.push(`  ${word} in ${openNote()}`)
    }
    /** Moves the caret to the start or the end of a line, so that it never stands inside a word. */
    const moveCaret = (): void => {
      const { text } = store.getSnapshot()
      const ends = [...text.matchAll(/$/gm)].map(({ index }) => index)
      const caret = ends[random(ends.length)]!
      store.setSelection({ start: caret, end: caret, direction: 'none' })
    }
    const breakLine = (): void => {
      const { text } = store.getSnapshot()
      const { start } = store.getSelection()
      store.edit(`${text.slice(0, start)}\n${text.slice(start)}`, {
        start,
        end: start,
      })
      store.setSelection({
        start: start + 1,
        end: start + 1,
        direction: 'none',
      })
    }

    const settle = async (): Promise<void> => {
      refusals = 0
      refusedReads = 0
      letIn()
      await Promise.all(waiting.splice(0))
      if (!(await store.flush())) expect(await store.retry()).toBe(true)
    }

    const snapshot = async (): Promise<
      Extract<OfflineEditorSnapshot, { phase: 'ready' }>
    > => {
      const main = await host.snapshot()
      if (main.phase !== 'ready') throw new Error('No note is open')
      return main
    }
    /** The finished lines, and those that still stand in a note. */
    const readFinished = async () => {
      const { completions } = await worker.call('undoHistory', {
        offset: 0,
        limit: 1000,
        search: '',
      })
      const shown = new Set<string | undefined>()
      for (const categoryId of live)
        for (const { completionId } of (
          await worker.call('draft', { categoryId })
        ).draft.rows)
          shown.add(completionId)
      return { completions, shown }
    }

    const step = async (): Promise<void> => {
      const kind = random(20)
      did.push(String(kind))
      if (kind <= 4) {
        leaveFinishedLine()
        if (random(2)) breakLine()
        write()
      } else if (kind <= 8) {
        // The person chooses, and types on at once. Sometimes main is too late with the rows.
        const categoryId = pick()
        const isLate = random(6) === 0
        const before = openNote()
        if (store.getSnapshot().unsavedCategoryCount > 0)
          for (const [word, typedIn] of words)
            if (typedIn !== categoryId && nowAt(typedIn) === categoryId)
              mayStandTwice.add(word)
        isTooLate = isLate
        waiting.push(
          store.command({
            type: 'select',
            commandId: randomUUID(),
            categoryId,
          }),
        )
        isTooLate = false
        did.push(`  chose ${categoryId}${isLate ? ', rows too late' : ''}`)
        if (!isLate) expect(openNote()).toBe(categoryId)
        else expect([before, categoryId]).toContain(openNote())
        write()
      } else if (kind === 9) moveCaret()
      else if (kind === 10) {
        const { start } = store.getSelection()
        if (lineAt(start)) beingFinished.add(lineAt(start))
        waiting.push(store.completeAt(start))
      } else if (kind === 11) {
        // An agent adds a line at the end or between others, finishes one, or chooses a note.
        const categoryId = pick()
        const what = random(4)
        const { draft } = await worker.call('draft', { categoryId })
        // With finished lines cleared, a note can have no row at all.
        const place = random(draft.rows.length || 1)
        const row = draft.rows[place]
        if (what === 1) {
          const text = `word${written++}.`
          did.push(`  an agent writes ${text} between lines of ${categoryId}`)
          const isWritten = await tryMeanwhile({
            type: 'save',
            commandId: randomUUID(),
            categoryId,
            baseRevision: draft.revision,
            rows: [
              ...draft.rows.slice(0, place),
              { id: randomUUID(), text },
              ...draft.rows.slice(place),
            ],
          })
          if (isWritten) words.set(text, categoryId)
        } else if (what === 2) {
          // Whoever changes the very line at the same moment keeps the words, and the record has them too.
          const { text, unsavedCategoryCount } = store.getSnapshot()
          const isChanged =
            openNote() === categoryId
              ? !text.split('\n').includes(row?.text ?? '')
              : unsavedCategoryCount > 0
          if (!row?.text || row.completionId || isChanged) return
          beingFinished.add(row.text)
          did.push(`  an agent finishes ${row.text} in ${categoryId}`)
          await tryMeanwhile({
            type: 'complete',
            commandId: randomUUID(),
            completionId: randomUUID(),
            categoryId,
            baseRevision: draft.revision,
            rowId: row.id,
            completedAt: Date.now(),
            timezone: 'Asia/Tokyo',
          })
        } else if (what === 0) {
          const title = `word${written++}.`
          words.set(title, categoryId)
          did.push(`  an agent writes ${title} into ${categoryId}`)
          const { view } = await worker.call('appendTask', {
            operationId: randomUUID(),
            categoryId,
            title,
            accountId: null,
          })
          fixture.publish({
            phase: 'ready',
            generation: 0,
            sync: LOCAL_ONLY_SYNC,
            workspace: view,
          })
          await tellMain(categoryId)
        } else {
          did.push(`  an agent chooses ${categoryId}`)
          await meanwhile({
            type: 'select',
            commandId: randomUUID(),
            categoryId,
          })
        }
      } else if (kind === 12) {
        // Somebody merges a category into another one: an agent, or the person, who can go on typing.
        const source = pick()
        const destinationId = live.find((id) => id !== source)
        if (live.length < 3 || !destinationId || source === categoryUuid(1))
          return
        const command = {
          type: 'categoryDelete',
          commandId: randomUUID(),
          categoryId: source,
          destinationId,
        } as const
        did.push(`  ${source} goes into ${destinationId}`)
        // The deletion of the person is a press in a dialog, and the letters before it have been saved by then.
        const isPerson = random(2) === 0
        if (isPerson) await settle()
        live.splice(live.indexOf(source), 1)
        merged.set(source, destinationId)
        if (isPerson) {
          waiting.push(store.categoryCommand(command))
          write()
        } else await meanwhile(command)
      } else if (kind === 13) {
        // The person makes a category. Sometimes main is too late, and the note opens with the answer.
        const categoryId = randomUUID()
        const command = {
          type: 'categoryCreate',
          commandId: randomUUID(),
          categoryId,
          name: `New ${++open}`,
          color: 'rose',
          parentId: null,
        } as const
        const isLate = random(3) === 0
        did.push(`  makes ${categoryId}${isLate ? ', too late' : ''}`)
        if (!isLate) await fixture.answerNow(command)
        const creating = store.categoryCommand(command)
        if (!isLate) expect(openNote()).toBe(categoryId)
        else {
          // The form stays open until the answer, so the person waits.
          letIn()
          refusals = 0
          refusedReads = 0
          await creating
        }
        live.push(categoryId)
        write()
      } else if (kind === 14) {
        // The answers are late from now on, or come.
        letIn()
        if (random(3)) gate = new Promise((done) => (letIn = done))
        did.push('  answers')
      } else if (kind === 15) {
        if (random(2)) refusals = 1 + random(2)
        else {
          await settle()
          gate = Promise.resolve()
        }
      } else if (kind === 16) {
        // Command+Z after a finish, or Undo in Details.
        const last = store.lastFinish()
        const { completions } = await readFinished()
        const line = last ?? completions[random(completions.length || 1)]
        if (!line || undone.has(line.id)) return
        did.push(`  opens ${line.title} again`)
        undone.add(line.id)
        waiting.push(store.undo(line.id))
      } else if (kind === 17) {
        // All lines of the note are finished, so that it is empty when finished lines are cleared.
        const { text } = store.getSnapshot()
        did.push(`  finishes all of ${JSON.stringify(text)}`)
        for (const line of text.split('\n')) if (line) beingFinished.add(line)
        waiting.push(store.completeLines(0, text.length))
        if (random(2)) write()
      } else if (kind === 18) refusedReads = 1 + random(2)
      else await startAnew()
    }

    /** The page dies, after it has saved everything or while the disk is full. Main keeps what it refused. */
    const startAnew = async (): Promise<void> => {
      letIn()
      gate = Promise.resolve()
      await Promise.all(waiting.splice(0))
      refusedReads = 0
      const isDiskFull = random(2) === 0
      refusals = isDiskFull ? Infinity : 0
      const isSaved = await store.flush()
      await new Promise((done) => setTimeout(done))
      did.push(
        `  starts anew, saved: ${isSaved}, main keeps ${JSON.stringify([...listed, ...unsaved.values()].map(({ rows }) => rows))}`,
      )
      const unsavedDrafts = [...listed, ...unsaved.values()]
      // The page has told main that nothing is left.
      if (isSaved) expect(unsavedDrafts).toEqual([])
      refusals = 0
      store.disconnect()
      const { unsavedDrafts: _, ...main } = await snapshot()
      // A deletion that the disk has refused ends with the page that would have sent it again.
      for (const { id } of main.workspace.categories)
        if (merged.delete(id)) live.push(id)
      fixture.publish({
        ...main,
        ...(unsavedDrafts.length > 0 ? { unsavedDrafts } : {}),
      })
      // eslint-disable-next-line require-atomic-updates -- the steps of one history wait for each other
      store = new DurableEditorStore(host)
      await store.connect()
    }

    /** Compares window and disk with what was typed. */
    const compare = async (): Promise<void> => {
      await settle()
      gate = Promise.resolve()
      // A merge that came last can still bring the last letters along.
      expect(await store.flush()).toBe(true)
      const { workspace } = await snapshot()
      const notes = new Map<string, string>()
      for (const { id } of workspace.categories)
        notes.set(id, await fixture.saved(id))
      const all = [...notes.values()].join('\n')
      const { completions, shown } = await readFinished()
      const left = completions.filter(({ id }) => !shown.has(id))
      did.push(
        `  on the disk: ${JSON.stringify([...notes])}, finished and gone: ${JSON.stringify(left.map(({ title }) => title))}`,
      )
      let lettersInNotes = 0
      for (const [word, category] of words) {
        const inNotes = all.split(word).length - 1
        const inLines = left.filter(({ title }) => title.includes(word))
        const count = inNotes + inLines.length
        expect(count, `${word} is there`).toBeGreaterThan(0)
        expect(count, `${word} is there once`).toBeLessThanOrEqual(
          mayStandTwice.has(word) ? 2 : 1,
        )
        lettersInNotes += inNotes * word.replaceAll(' ', '').length
        if (inNotes) expect(notes.get(nowAt(category)), word).toContain(word)
        else expect(inLines[0]?.categoryId, word).toBe(nowAt(category))
      }
      // Nothing else is in the notes, such as half a word.
      expect(all.replaceAll(/- \[[ x]\] |\s/g, '').length).toBe(lettersInNotes)
      expect(openNote()).toBe(workspace.selectedCategoryId)
      expect(store.getSnapshot()).toMatchObject({
        // A finish or an Undo can still say why it was refused, for example because its category is gone.
        text: notes.get(openNote()),
        save: 'saved',
        unsavedCategoryCount: 0,
      })
    }

    try {
      // Act / Assert
      for (let index = 0; index < STEPS; index++) {
        await step()
        if (index % 15 === 14) await compare()
      }
      await compare()
    } catch (error) {
      if (error instanceof Error)
        error.message = `${error.message}\nHistory ${history}:\n${did.join('\n')}`
      throw error
    } finally {
      store.disconnect()
    }
  },
  60_000,
)
