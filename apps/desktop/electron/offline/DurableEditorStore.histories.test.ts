/**
 * @fileoverview Made-up histories of a person who writes in several notes and goes from one to another without
 * waiting (#453). A real storage thread saves, its answers come late, an agent writes, chooses and merges
 * categories meanwhile, and now and then the disk refuses a change.
 *
 * Every word is written once and has a number. Whatever happens, each word has to be there once, whole, in the note
 * that was open when it was typed, or in the one that took over its writing.
 *
 * Value: protects=every letter and the note it belongs to; fails_when=a late answer, a choice, an agent or a full disk
 * drops a letter, doubles it or puts it into another note, or window and disk do not agree in the end; no_claim=the
 * keys of the real page, see switching.test.ts, and the place inside a note.
 *
 * `HISTORIES=500 pnpm exec vitest run --config vitest.config.electron.ts electron/offline/DurableEditorStore.histories.test.ts`
 * tries more of them, and `FROM=7` begins at another one. A failure prints the steps of its history.
 */
import { randomUUID } from 'node:crypto'

import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test } from 'vitest'

import { categoryUuid } from './deviceWorkspaceFixture'
import {
  closeFixtures,
  createFixture,
  LOCAL_ONLY_SYNC,
} from './durableEditorStoreTestkit'

const STEPS = 60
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
    const fixture = await createFixture('One', false, [], [], 3)
    const { store, worker, host } = fixture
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
    const words = new Map<string, string>()
    const waiting: Promise<unknown>[] = []
    let written = 0
    let open = 0
    let gate = Promise.resolve()
    let letIn = (): void => undefined

    // Main saves, tells everybody, and then answers. The answer can be late, and the disk can refuse the change.
    let refusals = 0
    fixture.command.mockImplementation(async (generation, command) => {
      if (refusals > 0) {
        refusals--
        return { ok: false, reason: 'storage-failed' }
      }
      const answer = await fixture.apply(generation, command)
      await gate
      return answer
    })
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

    /** Types a word letter by letter where the caret is, sometimes with a wrong letter that Backspace takes away. */
    const write = (): void => {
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
      letIn()
      await Promise.all(waiting.splice(0))
      if (!(await store.flush())) expect(await store.retry()).toBe(true)
    }

    const step = async (): Promise<void> => {
      const kind = random(16)
      did.push(String(kind))
      if (kind <= 4) {
        if (random(2)) breakLine()
        write()
      } else if (kind <= 8) {
        // The person chooses, and types on at once. Sometimes main is too late with the rows.
        const categoryId = pick()
        const isLate = random(6) === 0
        if (isLate) fixture.draftNow.mockReturnValueOnce(null)
        const before = openNote()
        waiting.push(
          store.command({
            type: 'select',
            commandId: randomUUID(),
            categoryId,
          }),
        )
        fixture.draftNow.mockReset()
        fixture.draftNow.mockImplementation(
          (_, id) => fixture.known.get(id) ?? null,
        )
        did.push(`  chose ${categoryId}${isLate ? ', rows too late' : ''}`)
        if (!isLate) expect(openNote()).toBe(categoryId)
        else expect([before, categoryId]).toContain(openNote())
        write()
      } else if (kind === 9) moveCaret()
      else if (kind === 10)
        waiting.push(store.completeAt(store.getSelection().start))
      else if (kind === 11) {
        // An agent adds a line at the end or between others, finishes one, or chooses a note.
        const categoryId = pick()
        const what = random(4)
        const { draft } = await worker.call('draft', { categoryId })
        const place = random(draft.rows.length)
        const row = draft.rows[place]!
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
          if (row.text === '' || row.completionId) return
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
          await creating
        }
        live.push(categoryId)
        write()
      } else if (kind === 14) {
        // The answers are late from now on, or come.
        letIn()
        if (random(3)) gate = new Promise((done) => (letIn = done))
        did.push('  answers')
      } else if (random(2)) refusals = 1 + random(2)
      else {
        await settle()
        gate = Promise.resolve()
      }
    }

    /** Compares window and disk with what was typed. */
    const compare = async (): Promise<void> => {
      await settle()
      gate = Promise.resolve()
      // A merge that came last can still bring the last letters along.
      expect(await store.flush()).toBe(true)
      const { workspace } = (await host.snapshot()) as Extract<
        Awaited<ReturnType<typeof host.snapshot>>,
        { phase: 'ready' }
      >
      const notes = new Map<string, string>()
      for (const { id } of workspace.categories)
        notes.set(id, await fixture.saved(id))
      const all = [...notes.values()].join('\n')
      for (const [word, category] of words) {
        expect(all.split(word).length - 1, `${word} is there once`).toBe(1)
        expect(notes.get(nowAt(category)), word).toContain(word)
      }
      const typed = all.replaceAll(/- \[[ x]\] |\s/g, '')
      const expected = [...words.keys()].join('').length
      expect(typed.length).toBe(expected + 'OneDestinationwriting'.length)
      expect(openNote()).toBe(workspace.selectedCategoryId)
      expect(store.getSnapshot()).toMatchObject({
        text: notes.get(openNote()),
        save: 'saved',
        error: null,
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
    }
  },
  60_000,
)
