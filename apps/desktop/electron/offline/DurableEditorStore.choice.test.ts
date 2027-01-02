/**
 * @fileoverview Another note opens at the moment of the press, and main saves the choice afterwards (#453).
 *
 * The letters that follow the press have to stand in the chosen note, whatever main answers and whenever.
 */
import { randomUUID } from 'node:crypto'

import type {
  OfflineEditorSnapshot,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { afterEach, expect, test, vi } from 'vitest'

import { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'

import { categoryUuid } from './deviceWorkspaceFixture'
import {
  CATEGORY_ONE,
  CATEGORY_TWO,
  closeFixtures,
  createFixture,
  LOCAL_ONLY_SYNC,
} from './durableEditorStoreTestkit'

const CATEGORY_THREE = categoryUuid(3)

afterEach(closeFixtures)

type Fixture = Awaited<ReturnType<typeof createFixture>>

/** Chooses a note, as a press in the menu does. Nobody waits for the answer.
 * @example choose(store, CATEGORY_TWO)
 */
const choose = async (
  store: DurableEditorStore,
  categoryId: string,
): Promise<boolean> =>
  store.command({ type: 'select', commandId: randomUUID(), categoryId })

/** Types at the caret, as the keyboard does.
 * @example type(store, 'Pay the rent')
 */
function type(store: DurableEditorStore, letters: string): void {
  for (const letter of letters) {
    const { text } = store.getSnapshot()
    const { start, end } = store.getSelection()
    store.edit(text.slice(0, start) + letter + text.slice(end), { start, end })
    store.setSelection({ start: start + 1, end: start + 1, direction: 'none' })
  }
}

/** Reads the note in the window: the name that stands above it, and its text.
 * @example seen(store) // => [CATEGORY_TWO, 'Destination writing']
 */
function seen(store: DurableEditorStore): [string, string] {
  const { main, text } = store.getSnapshot()
  if (main.phase !== 'ready') throw new Error('No note is open')
  return [main.workspace.selectedCategoryId, text]
}

/** Lets an agent or the sync do something, and tells the window.
 * @example await meanwhile(fixture, { type: 'categoryDelete', ... })
 */
async function meanwhile(
  { worker, publish }: Fixture,
  command: WorkspaceCommand,
): Promise<void> {
  const { writtenDraft: _, ...workspace } = await worker.call(
    'command',
    command,
  )
  publish({ phase: 'ready', generation: 0, sync: LOCAL_ONLY_SYNC, workspace })
}

// Value: protects=letters typed right after another category is chosen; fails_when=the note opens only with the answer of main, so that they go nowhere or into the note before; no_claim=the keys of the real page, see switching.test.ts.
test('another note is open at the moment of the press, and takes the letters that follow', async () => {
  // Arrange: main is slow to save the last letter of the note before
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, '!')
  const delivery = fixture.hold('save')

  // Act
  const choosing = choose(store, CATEGORY_TWO)

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing'])

  // Act
  type(store, ' Pay')
  await delivery.ready()
  type(store, ' the rent')
  delivery.release()
  await choosing
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([
    CATEGORY_TWO,
    'Destination writing Pay the rent',
  ])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe(
    'Destination writing Pay the rent',
  )
  expect((await fixture.worker.call('open', null)).selectedCategoryId).toBe(
    CATEGORY_TWO,
  )
})

// Value: protects=letters for each of several notes; fails_when=the letters for all chosen notes end up in the last one, or an earlier answer opens an earlier note again; no_claim=none beyond protects.
test('three choices in a row leave the letters for each note in that note', async () => {
  // Arrange
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  const delivery = fixture.hold('save')
  type(store, ' a')

  // Act
  const choices = [choose(store, CATEGORY_TWO)]
  type(store, ' b')
  await delivery.ready()
  choices.push(choose(store, CATEGORY_THREE))
  type(store, 'c')
  choices.push(choose(store, CATEGORY_TWO))
  type(store, ' d')
  delivery.release()
  await Promise.all(choices)
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing b d'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First a')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing b d')
  expect(await fixture.saved(CATEGORY_THREE)).toBe('c')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(CATEGORY_TWO)
})

// Value: protects=letters for the note that somebody comes back to; fails_when=they go into the note between, or its late answer opens it again; no_claim=none beyond protects.
test('whoever goes back to the first note before main has answered writes on there', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  const delivery = fixture.hold('select')
  const there = choose(store, CATEGORY_TWO)
  await delivery.ready()

  // Act
  const back = choose(store, CATEGORY_ONE)
  type(store, ' again')
  const beforeAnswer = seen(store)
  delivery.release()
  await Promise.all([there, back])
  await store.flush()

  // Assert
  expect(beforeAnswer).toEqual([CATEGORY_ONE, 'First again'])
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First again'])
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(CATEGORY_ONE)
})

// Value: protects=a line of an agent and the letters of the writer; fails_when=the note that opened with older rows overwrites the line, or the answer of main overwrites the letters; no_claim=where the agent's line stands.
test('a line that an agent has just written into the chosen note stays, and so do the letters', async () => {
  // Arrange: this window does not know of the line yet
  const fixture = await createFixture('First')
  const { store } = fixture
  await fixture.worker.call('appendTask', {
    operationId: randomUUID(),
    categoryId: CATEGORY_TWO,
    title: 'Agent line',
    accountId: null,
  })

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')
  await choosing
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([
    CATEGORY_TWO,
    'Destination writing Pay\n- [ ] Agent line',
  ])
  expect(await fixture.saved(CATEGORY_TWO)).toBe(
    'Destination writing Pay\n- [ ] Agent line',
  )
})

// Value: protects=a line of an agent in an empty note; fails_when=the first letter of the writer, typed in the same moment, takes the line away; no_claim=which of the two stands first.
test('a line that an agent writes into an empty note stays when the writer begins there at the same moment', async () => {
  // Arrange: this window does not know of the line yet
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  const choosing = choose(store, CATEGORY_THREE)
  await fixture.worker.call('appendTask', {
    operationId: randomUUID(),
    categoryId: CATEGORY_THREE,
    title: 'Agent line',
    accountId: null,
  })

  // Act
  type(store, 'Pay')
  await choosing
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_THREE, 'Pay\n- [ ] Agent line'])
  expect(await fixture.saved(CATEGORY_THREE)).toBe('Pay\n- [ ] Agent line')
})

// Value: protects=letters for a category that goes away in the same moment; fails_when=the choice is refused, the note before comes back, and the letters cannot be saved anywhere; no_claim=a category that is gone without a trace, see the next test.
test('when an agent merges the chosen category into another one, its writing and the new letters open there', async () => {
  // Arrange
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  await fixture.worker.call('command', {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_THREE,
  })

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')
  await choosing
  type(store, ' the rent')
  expect(await store.flush()).toBe(true)

  // Assert
  expect(seen(store)).toEqual([
    CATEGORY_THREE,
    'Destination writing Pay the rent',
  ])
  expect(store.getSnapshot()).toMatchObject({ save: 'saved', error: null })
  expect(await fixture.saved(CATEGORY_THREE)).toBe(
    'Destination writing Pay the rent',
  )
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First')
})

// Value: protects=the note that is there; fails_when=a category without a trace stays open as a note that cannot be saved; no_claim=how a category goes without a trace.
test('a chosen category that is nowhere leaves the note before open and says so', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture

  // Act
  const isOpen = await choose(store, randomUUID())

  // Assert
  expect(isOpen).toBe(false)
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First'])
  expect(store.getSnapshot()).toMatchObject({
    save: 'saved',
    error: 'This category is not on this Mac any more. Choose another one.',
  })
})

// Value: protects=the word why a choice did not stay; fails_when=the chosen note closes again without a reason; no_claim=how a category goes without a trace.
test('a chosen note whose category main does not know gives way to the note before, which says why', async () => {
  // Arrange: only this window still has the category
  const fixture = await createFixture('First')
  const { store } = fixture
  const gone = randomUUID()
  fixture.draftNow.mockReturnValueOnce({
    categoryId: gone,
    draft: { revision: 0, rows: [{ id: randomUUID(), text: 'Old' }] },
  })

  // Act
  const choosing = choose(store, gone)
  const atOnce = seen(store)
  await choosing

  // Assert
  expect(atOnce).toEqual([gone, 'Old'])
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First'])
  expect(store.getSnapshot().error).toBe(
    'This category is not on this Mac any more. Choose another one.',
  )
})

// Value: protects=letters while the disk is full; fails_when=a save that fails closes the chosen note under the letters, or Retry forgets the choice; no_claim=the words of the message.
test('the chosen note stays open when the note before cannot be saved, and Retry saves both and the choice', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, '!')
  fixture.command.mockResolvedValueOnce({ ok: false, reason: 'storage-failed' })

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')
  await choosing

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(store.getSnapshot()).toMatchObject({
    save: 'failed',
    unsavedCategoryCount: 2,
  })

  // Act
  const isSaved = await store.retry()

  // Assert
  expect(isSaved).toBe(true)
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(store.getSnapshot().save).toBe('saved')
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(CATEGORY_TWO)
})

// Value: protects=letters at a quit, an update or a hide right after a choice; fails_when=the save before the exit reports success without the letters, or the next start opens the note before; no_claim=the exit itself.
test('a quit right after a choice saves the letters of both notes and the choice', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, '!')
  void choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Act
  fixture.requestFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())

  // Assert
  expect(fixture.replyFlush).toHaveBeenCalledWith(
    expect.anything(),
    true,
    CATEGORY_TWO,
  )
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(CATEGORY_TWO)
})

// Value: protects=the file that Command+S means; fails_when=the answer names the note that main still has, or one that was chosen after the key; no_claim=the file itself, see NoteFiles.test.ts.
test('a file save names the note that was open at its key', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  void choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Act
  fixture.requestFileFlush()
  void choose(store, CATEGORY_ONE)
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())

  // Assert
  expect(fixture.replyFlush).toHaveBeenCalledWith(
    expect.anything(),
    true,
    CATEGORY_TWO,
  )
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
})

// Value: protects=letters typed while an AI agent reads or changes a note; fails_when=its question turns the field off, as up to 0.40.0, or waits for the end of a word; no_claim=the keys of the real page, see agents.test.ts.
test('a question of an agent saves what is typed and lets the writer go on', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, ' and')

  // Act
  fixture.requestAgentFlush()
  const isFieldOff = store.getSnapshot().exitPending
  type(store, ' more')
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())

  // Assert
  expect(isFieldOff).toBe(false)
  expect(fixture.replyFlush).toHaveBeenCalledWith(
    expect.anything(),
    true,
    CATEGORY_ONE,
  )
  expect(await fixture.saved(CATEGORY_ONE)).toContain('First and')
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First and more'])

  // Act: with an open word of an input method, the agent has to ask again later
  store.setComposing(true)
  fixture.requestAgentFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledTimes(2))

  // Assert
  expect(fixture.replyFlush.mock.calls[1]?.[1]).toBe(false)
})

// Value: protects=the note under the fingers; fails_when=news from main that do not know the choice yet, or come late, bring back the note before or its name; no_claim=what the news say besides.
test('news from main that do not know the choice yet change nothing in the chosen note', async () => {
  // Arrange: the sync and an older view of the workspace arrive while the choice waits
  const fixture = await createFixture('First')
  const { store } = fixture
  const before = await fixture.host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  const delivery = fixture.hold('save')
  type(store, '!')
  void store.flush()
  await delivery.ready()
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Act
  const late: OfflineEditorSnapshot = {
    ...before,
    sync: { ...LOCAL_ONLY_SYNC, state: 'syncing' },
  }
  fixture.publish(late)
  const whileWaiting = seen(store)
  delivery.release()
  await choosing
  fixture.publish(late)
  await store.flush()

  // Assert
  expect(whileWaiting).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
})

// Value: protects=the last word of several who choose; fails_when=an earlier choice of an agent wins over the later one of the writer, or the other way round; no_claim=which tools of an agent choose a note.
test('of an agent and the writer, the one who chose last decides which note is open', async () => {
  // Arrange
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  const delivery = fixture.hold('save')
  type(store, '!')
  void store.flush()
  await delivery.ready()

  // Act: the agent chooses, and its news comes after the press of the writer
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')
  await meanwhile(fixture, {
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_THREE,
  })
  delivery.release()
  await choosing

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])

  // Act: now the agent is the later one
  await meanwhile(fixture, {
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_THREE,
  })
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_THREE, ''])
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
})

// Value: protects=Command+Return right after a choice; fails_when=it finishes nothing, or a line of the note before; no_claim=the key.
test('a line that is finished right after a choice is finished in the chosen note', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  type(store, '\nPay')
  const isFinished = await store.completeAt(store.getSelection().start)
  await choosing
  await store.flush()

  // Assert
  expect(isFinished).toBe(true)
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First')
  expect(await fixture.saved(CATEGORY_TWO)).toBe(
    'Destination writing\n- [x] Pay',
  )
})

// Value: protects=the place in a note; fails_when=a note that somebody comes back to has its caret somewhere else; no_claim=the scroll position.
test('a note that was open before keeps its caret', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  store.setSelection({ start: 2, end: 2, direction: 'none' })
  await choose(store, CATEGORY_TWO)
  const inNewNote = store.getSelection()

  // Act
  void choose(store, CATEGORY_ONE)

  // Assert
  expect(inNewNote).toEqual({ start: 19, end: 19, direction: 'none' })
  expect(store.getSelection()).toEqual({ start: 2, end: 2, direction: 'none' })
})

// Value: protects=letters while main gives no answer; fails_when=they go nowhere, or replace what is selected in the note that stays; no_claim=how long the page waits.
test('without the rows of the chosen note, the note before takes the letters behind its selection', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  store.setSelection({ start: 0, end: 5, direction: 'forward' })
  fixture.draftNow.mockReturnValueOnce(null)
  const delivery = fixture.hold('select')

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First Pay'])

  // Act
  await delivery.ready()
  delivery.release()
  await choosing
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First Pay')
})

const newCategory = (
  name: string,
): Extract<WorkspaceCommand, { type: 'categoryCreate' }> => ({
  type: 'categoryCreate',
  commandId: randomUUID(),
  categoryId: randomUUID(),
  name,
  color: 'rose',
  parentId: null,
})

// Value: protects=letters for a new category; fails_when=its note opens only later, or a choice that main saves after it takes it away again; no_claim=the form.
test('a new category is open before the next letter, also when a choice before it still waits', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  const delivery = fixture.hold('save')
  type(store, '!')
  void store.flush()
  await delivery.ready()
  const choosing = choose(store, CATEGORY_TWO)
  type(store, ' Pay')
  const command = newCategory('Ideas')
  await fixture.answerNow(command)

  // Act
  const creating = store.categoryCommand(command)
  const atOnce = seen(store)
  type(store, 'Write a book')
  delivery.release()
  expect(await creating).toEqual({ ok: true })
  await choosing
  await store.flush()

  // Assert
  expect(atOnce).toEqual([command.categoryId, ''])
  expect(seen(store)).toEqual([command.categoryId, 'Write a book'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
  expect(await fixture.saved(command.categoryId)).toBe('Write a book')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(command.categoryId)
})

// Value: protects=letters typed just before a new category is made; fails_when=the new note takes away their autosave; no_claim=none beyond protects.
test('letters of the note before are saved by themselves after a new category has opened', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, '!')
  const command = newCategory('Ideas')
  await fixture.answerNow(command)

  // Act
  await store.categoryCommand(command)

  // Assert
  await vi.waitFor(async () =>
    expect(await fixture.saved(CATEGORY_ONE)).toBe('First!'),
  )
  expect(seen(store)).toEqual([command.categoryId, ''])
})

// Value: protects=the open note and the form; fails_when=a name that is taken opens a note that is not there; no_claim=the words of the refusal.
test('a name that is taken makes no category and leaves the note open', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const command = newCategory('General')
  await fixture.answerNow(command)

  // Act
  const outcome = await fixture.store.categoryCommand(command)

  // Assert
  expect(outcome).toEqual({ ok: false, reason: 'name-taken-local' })
  expect(seen(fixture.store)).toEqual([CATEGORY_ONE, 'First'])
  expect(fixture.command).not.toHaveBeenCalled()
  expect(fixture.store.getSnapshot()).toMatchObject({
    save: 'saved',
    error: null,
  })
})

// Value: protects=letters typed while the open category is deleted; fails_when=they stay in a note that is gone, where nothing can save them; no_claim=the dialog.
test('letters typed while the open category is being deleted go with its writing', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  await choose(store, CATEGORY_TWO)
  const delivery = fixture.hold('categoryDelete')
  const deleting = store.categoryCommand({
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_ONE,
  })
  await delivery.ready()

  // Act
  type(store, ' Pay')
  const whileWaiting = seen(store)
  delivery.release()
  expect(await deleting).toEqual({ ok: true })
  type(store, ' the rent')
  expect(await store.flush()).toBe(true)

  // Assert
  expect(whileWaiting).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(seen(store)).toEqual([
    CATEGORY_ONE,
    'First\n\nDestination writing Pay the rent',
  ])
  expect(await fixture.saved(CATEGORY_ONE)).toBe(
    'First\n\nDestination writing Pay the rent',
  )
  expect(store.getSnapshot()).toMatchObject({ save: 'saved', error: null })
})

// Value: protects=the line that somebody is writing while an agent, Settings or the sync takes its category away; fails_when=the last letters go off the screen, or can never be saved because their category is gone; no_claim=the scroll position.
test('whoever writes in a category that an agent merges into another one writes on in the same line', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  await choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Act
  await meanwhile(fixture, {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_ONE,
  })

  // Assert
  expect(seen(store)).toEqual([
    CATEGORY_ONE,
    'First\n\nDestination writing Pay',
  ])

  // Act
  type(store, ' the rent')
  expect(await store.flush()).toBe(true)

  // Assert
  expect(seen(store)).toEqual([
    CATEGORY_ONE,
    'First\n\nDestination writing Pay the rent',
  ])
  expect(await fixture.saved(CATEGORY_ONE)).toBe(
    'First\n\nDestination writing Pay the rent',
  )
  expect(store.getSnapshot()).toMatchObject({
    save: 'saved',
    error: null,
    unsavedCategoryCount: 0,
  })
})

// Value: protects=letters that are written on in the open note after another note has come into it; fails_when=the window saves one of the two and forgets the other; no_claim=where the writing of the merged note stands.
test('letters of a note that an agent merges into the open one are saved, and so is what is written on there', async () => {
  // Arrange: letters in a note that somebody has just left
  const fixture = await createFixture('First')
  const { store } = fixture
  await choose(store, CATEGORY_TWO)
  fixture.command.mockResolvedValueOnce({ ok: false, reason: 'storage-failed' })
  type(store, ' Pay')
  await choose(store, CATEGORY_ONE)
  await meanwhile(fixture, {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_ONE,
  })

  // Act
  await store.retry()
  type(store, '!')
  expect(await store.flush()).toBe(true)

  // Assert
  const text = store.getSnapshot().text
  expect(text).toContain('!')
  expect(text).toContain('Destination writing Pay')
  expect(await fixture.saved(CATEGORY_ONE)).toBe(text)
})

/** The notes and their letters that main would show to a page that starts anew.
 * @example expect(keptByMain(fixture)).toEqual([[CATEGORY_ONE, 'First!']])
 */
function keptByMain({ keepUnsaved }: Fixture): [string, string][] {
  const [, drafts = []] = keepUnsaved.mock.lastCall ?? []
  return drafts.map(({ categoryId, rows }) => [
    categoryId,
    rows.map(({ text }) => text).join('\n'),
  ])
}

/** Refuses the next commands, as a full disk does.
 * @example refuse(fixture, 2)
 */
function refuse({ command }: Fixture, count: number): void {
  for (let index = 0; index < count; index++)
    command.mockResolvedValueOnce({ ok: false, reason: 'storage-failed' })
}

// Value: protects=a line that an agent has finished in a note that somebody visited before; fails_when=the note opens with its old rows because another note is being saved, and the first letter takes the finished line away; no_claim=an agent that finishes the very line at the same moment.
test('a note that was open before shows what an agent did in it, also while another note is being saved', async () => {
  // Arrange: an agent finishes the line of a note that is not open
  const fixture = await createFixture('First')
  const { store, worker } = fixture
  await choose(store, CATEGORY_TWO)
  await choose(store, CATEGORY_ONE)
  const { draft } = await worker.call('draft', { categoryId: CATEGORY_TWO })
  await worker.call('command', {
    type: 'complete',
    commandId: randomUUID(),
    completionId: randomUUID(),
    categoryId: CATEGORY_TWO,
    baseRevision: draft.revision,
    rowId: draft.rows[0]!.id,
    completedAt: Date.now(),
    timezone: 'Asia/Tokyo',
  })
  fixture.known.set(
    CATEGORY_TWO,
    await worker.call('draft', { categoryId: CATEGORY_TWO }),
  )
  type(store, '!')
  const delivery = fixture.hold('save')
  void store.flush()
  await delivery.ready()

  // Act
  const choosing = choose(store, CATEGORY_TWO)
  const atOnce = seen(store)
  type(store, '\nPay')
  delivery.release()
  await choosing
  await store.flush()

  // Assert
  expect(atOnce).toEqual([CATEGORY_TWO, '- [x] Destination writing'])
  expect(await fixture.saved(CATEGORY_TWO)).toBe(
    '- [x] Destination writing\nPay',
  )
})

// Value: protects=each letter and each line once, when a deleted category could not be saved before; fails_when=the same line is written on in two notes that are one on the disk; no_claim=none beyond protects.
test('a note whose unsaved letters belong to a category that Settings has merged into it opens with them', async () => {
  // Arrange: letters that the disk refused, in a category that goes into an empty one meanwhile
  const fixture = await createFixture('First', false, [], [], 3)
  const { store, worker } = fixture
  await choose(store, CATEGORY_TWO)
  type(store, 'x')
  refuse(fixture, 1)
  await store.flush()
  await worker.call('command', {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_THREE,
  })
  fixture.known.set(
    CATEGORY_THREE,
    await worker.call('draft', { categoryId: CATEGORY_THREE }),
  )

  // Act
  const choosing = choose(store, CATEGORY_THREE)
  type(store, 'y')
  await choosing
  expect(await store.flush()).toBe(true)

  // Assert
  expect(seen(store)).toEqual([CATEGORY_THREE, 'Destination writingxy'])
  expect(await fixture.saved(CATEGORY_THREE)).toBe('Destination writingxy')
})

// Value: protects=the new category under the fingers; fails_when=a choice that the disk refused before is saved later and opens its note again; no_claim=none beyond protects.
test('a choice that the disk refused does not come back after a new category was made', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  refuse(fixture, 1)
  await choose(store, CATEGORY_TWO)
  const command = newCategory('Ideas')
  await fixture.answerNow(command)

  // Act
  await store.categoryCommand(command)
  type(store, 'x')
  await store.flush()
  type(store, 'y')
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([command.categoryId, 'xy'])
  expect(await fixture.saved(command.categoryId)).toBe('xy')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(command.categoryId)
})

// Value: protects=Command+Return just before a new category; fails_when=the finish that the disk refused is forgotten; no_claim=none beyond protects.
test('a finish that the disk refused while a category was made is done afterwards', async () => {
  // Arrange: the answer to the finish comes only after the new category
  const fixture = await createFixture('Tea')
  const { store } = fixture
  let answerFinish = (): void => undefined
  fixture.command.mockReturnValueOnce(
    new Promise((resolve) => {
      answerFinish = (): void =>
        resolve({ ok: false, reason: 'storage-failed' })
    }),
  )
  const finishing = store.completeAt(0)
  const command = newCategory('Ideas')
  await fixture.answerNow(command)

  // Act
  const creating = store.categoryCommand(command)
  answerFinish()
  await Promise.all([finishing, creating])
  await store.retry()

  // Assert
  expect(await fixture.saved(CATEGORY_ONE)).toBe('- [x] Tea')
  expect(seen(store)).toEqual([command.categoryId, ''])
})

// Value: protects=the last of several choices; fails_when=a choice whose rows came too late is sent after a later one and opens its note under the fingers; no_claim=none beyond protects.
test('a choice whose rows came too late opens nothing when somebody has chosen another note since', async () => {
  // Arrange
  const fixture = await createFixture('a', false, [], [], 3)
  const { store } = fixture
  type(store, '1')
  const delivery = fixture.hold('save')

  // Act
  const choices = [choose(store, CATEGORY_TWO)]
  await delivery.ready()
  fixture.draftNow.mockReturnValueOnce(null)
  choices.push(choose(store, CATEGORY_THREE))
  choices.push(choose(store, CATEGORY_ONE))
  delivery.release()
  await Promise.all(choices)
  type(store, '!')
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, 'a1!'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('a1!')
  const { selectedCategoryId } = await fixture.worker.call('open', null)
  expect(selectedCategoryId).toBe(CATEGORY_ONE)
})

// Value: protects=the last of several choices; fails_when=a choice whose rows came too late never opens, because an earlier one is open and not saved yet; no_claim=none beyond protects.
test('a choice whose rows came too late opens with the answer, also behind another choice', async () => {
  // Arrange
  const fixture = await createFixture('a', false, [], [], 3)
  const { store } = fixture
  const first = choose(store, CATEGORY_TWO)
  fixture.draftNow.mockReturnValueOnce(null)

  // Act
  const second = choose(store, CATEGORY_THREE)
  await Promise.all([first, second])

  // Assert
  expect(seen(store)).toEqual([CATEGORY_THREE, ''])
})

// Value: protects=a file that somebody opens, and the work of an agent, after a choice that the disk refused; fails_when=the save before them says yes although main still has another note open; no_claim=the file, see NoteFiles.test.ts.
test('a save for a file also saves a choice that the disk refused before, or says no', async () => {
  // Arrange
  const fixture = await createFixture('Home')
  const { store, worker } = fixture
  type(store, '!')
  refuse(fixture, 1)
  await choose(store, CATEGORY_TWO)

  // Act: the disk takes the letters, and refuses the choice again
  const { command } = fixture
  const isSelect = vi.fn(fixture.apply)
  command.mockImplementation(async (generation, input) =>
    input.type === 'select' && isSelect.mock.calls.length === 0
      ? (isSelect(generation, input), { ok: false, reason: 'storage-failed' })
      : fixture.apply(generation, input),
  )
  fixture.requestFileFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledOnce())

  // Assert
  expect(fixture.replyFlush.mock.calls[0]?.[1]).toBe(false)

  // Act
  fixture.requestFileFlush()
  await vi.waitFor(() => expect(fixture.replyFlush).toHaveBeenCalledTimes(2))

  // Assert
  expect(fixture.replyFlush.mock.calls[1]?.[1]).toBe(true)
  expect((await worker.call('open', null)).selectedCategoryId).toBe(
    CATEGORY_TWO,
  )
  await meanwhile(fixture, {
    type: 'select',
    commandId: randomUUID(),
    categoryId: CATEGORY_ONE,
  })
  expect(seen(store)).toEqual([CATEGORY_ONE, 'Home!'])
})

// Value: protects=letters of several notes that the disk refused, when the page dies; fails_when=the new page shows only those of the open note, or Retry forgets the others; no_claim=how main keeps them, see OfflineEditorController.test.ts.
test('a page that starts anew has the unsaved letters of every note, and Retry saves them all', async () => {
  // Arrange: main has kept two refused saves
  const fixture = await createFixture('First')
  const before = await fixture.host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  const unsaved = (
    categoryId: string,
    text: string,
  ): Extract<WorkspaceCommand, { type: 'save' }> => ({
    type: 'save',
    commandId: randomUUID(),
    categoryId,
    baseRevision: 0,
    rows: [{ id: randomUUID(), text }],
  })
  fixture.publish({
    ...before,
    unsavedDrafts: [
      unsaved(CATEGORY_ONE, 'First!'),
      unsaved(CATEGORY_TWO, 'Destination writing Pay'),
    ],
  })
  const page = new DurableEditorStore(fixture.host)

  // Act
  await page.connect()

  // Assert
  expect(page.getSnapshot()).toMatchObject({
    text: 'First!',
    save: 'failed',
    unsavedCategoryCount: 2,
  })
  // Writing goes on behind the letters that came back.
  expect(page.getSelection()).toMatchObject({ start: 6, end: 6 })
  void choose(page, CATEGORY_TWO)
  expect(seen(page)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])

  // Act
  expect(await page.retry()).toBe(true)

  // Assert
  expect(page.getSnapshot()).toMatchObject({ save: 'saved', error: null })
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
  page.disconnect()
})

// Value: protects=letters in a note into which another one goes; fails_when=the window has the note twice then, and shows the one without them; no_claim=none beyond protects.
test('a note into which the deleted one goes keeps its unsaved letters in sight, also for somebody who comes back to it', async () => {
  // Arrange: the open category goes into another one, and the answer is late
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  await choose(store, CATEGORY_TWO)
  const delivery = fixture.hold('categoryDelete')
  const deleting = store.categoryCommand({
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_TWO,
    destinationId: CATEGORY_ONE,
  })
  await delivery.ready()
  const choices = [choose(store, CATEGORY_ONE)]
  type(store, '!')
  choices.push(choose(store, CATEGORY_THREE))

  // Act: the disk refuses the letters, and the writer comes back before they are saved
  refuse(fixture, 1)
  delivery.release()
  await deleting
  await Promise.all(choices)
  void choose(store, CATEGORY_ONE)

  // Assert
  expect(seen(store)[1]).toContain('First!')

  // Act
  type(store, '?')
  expect(await store.retry()).toBe(true)

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, 'First!?\n\nDestination writing'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe(
    'First!?\n\nDestination writing',
  )
})

// Value: protects=letters typed into a note whose last line was finished and cleared; fails_when=the empty note is taken for one that has gone into the next one, and the letters go there; no_claim=none beyond protects.
test.each(['at once', 'after another look at the note'])(
  'letters typed after the only line was finished and cleared stay in their note, %s',
  async (when) => {
    // Arrange: a note without any row
    const fixture = await createFixture('First', true)
    const { store } = fixture
    expect(await store.completeAt(0)).toBe(true)
    if (when !== 'at once') {
      await choose(store, CATEGORY_TWO)
      await choose(store, CATEGORY_ONE)
    }

    // Act
    type(store, 'Buy milk')
    const choosing = choose(store, CATEGORY_TWO)
    const atOnce = seen(store)
    await choosing
    await store.flush()

    // Assert
    expect(atOnce).toEqual([CATEGORY_TWO, 'Destination writing'])
    expect(await fixture.saved(CATEGORY_ONE)).toBe('Buy milk')
    expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing')
  },
)

// Value: protects=the word that somebody is writing in an empty note while its category is merged into another one; fails_when=the note changes under the fingers, and the word is torn into two notes; no_claim=where the word stands.
test('a word begun in an empty note stays whole when an agent merges its category into another one', async () => {
  // Arrange
  const fixture = await createFixture('First', false, [], [], 3)
  const { store } = fixture
  await choose(store, CATEGORY_THREE)
  type(store, 'Buy mi')
  const command = {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_THREE,
    destinationId: CATEGORY_ONE,
  } as const
  fixture.draftNow.mockImplementation(
    () => fixture.known.get(CATEGORY_ONE) ?? null,
  )

  // Act
  await meanwhile(fixture, command)
  type(store, 'lk')
  await store.flush()

  // Assert
  expect(await fixture.saved(CATEGORY_ONE)).toBe('Buy milk\nFirst')
  expect(seen(store)).toEqual([CATEGORY_ONE, 'Buy milk\nFirst'])
})

// Value: protects=letters of two notes at once while the disk is full; fails_when=main has only those of the first one, and the page dies; no_claim=how main keeps them, see OfflineEditorController.test.ts.
test('when the disk refuses a save, main has the letters of every note', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  refuse(fixture, 10)
  type(store, '!')
  await choose(store, CATEGORY_TWO)
  type(store, ' Pay')

  // Act
  expect(await store.flush()).toBe(false)

  // Assert
  expect(keptByMain(fixture)).toEqual([
    [CATEGORY_ONE, 'First!'],
    [CATEGORY_TWO, 'Destination writing Pay'],
  ])

  // Act: the disk takes them
  fixture.command.mockReset()
  expect(await store.flush()).toBe(true)

  // Assert: no later page brings them back
  expect(keptByMain(fixture)).toEqual([])
})

// Value: protects=the open note, when a chosen one could not be read and is gone by then; fails_when=the letters of the open note go where the chosen category went; no_claim=the words of the message.
test('a choice that comes too late for a merged category leaves the open note and its letters alone', async () => {
  // Arrange: main does not tell the rows in time, and an agent merges the chosen category meanwhile
  const fixture = await createFixture('First', false, [], [], 3)
  const { store, worker } = fixture
  await choose(store, CATEGORY_TWO)
  await worker.call('command', {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_THREE,
    destinationId: CATEGORY_ONE,
  })
  fixture.draftNow.mockReturnValueOnce(null)

  // Act
  const choosing = choose(store, CATEGORY_THREE)
  type(store, ' Pay')
  await choosing
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing Pay'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First')
  expect(await fixture.saved(CATEGORY_TWO)).toBe('Destination writing Pay')
})

// Value: protects=the next line of somebody who comes back; fails_when=the caret stands before the line above the finished one, so that the letters are glued to its words; no_claim=a line that stays in its note when it is finished.
test('whoever finishes the last line and leaves at once comes back to the caret behind the line above it', async () => {
  // Arrange: finished lines leave their note
  const fixture = await createFixture('Bread\nTea', true)
  const { store } = fixture
  const delivery = fixture.hold('complete')
  const finishing = store.completeAt(store.getSelection().start)
  await delivery.ready()

  // Act: the answer comes while another note is open
  const choosing = choose(store, CATEGORY_TWO)
  delivery.release()
  await finishing
  await choosing
  await choose(store, CATEGORY_ONE)
  type(store, '!')

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, 'Bread!'])
})

// Value: protects=the place that the writer has chosen; fails_when=the late answer to a finish puts the caret elsewhere, and the letters go into another line; no_claim=none beyond protects.
test('whoever is back before the finish is answered keeps the caret where they have put it', async () => {
  // Arrange
  const fixture = await createFixture('Bread\nTea', true)
  const { store } = fixture
  const delivery = fixture.hold('complete')
  const finishing = store.completeAt(store.getSelection().start)
  await delivery.ready()

  // Act
  void choose(store, CATEGORY_TWO)
  const choosing = choose(store, CATEGORY_ONE)
  store.setSelection({ start: 1, end: 1, direction: 'none' })
  delivery.release()
  await finishing
  await choosing
  type(store, '!')

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, 'B!read'])
})

// Value: protects=a finish of several lines; fails_when=the lines that main has not answered yet stay open because another note is open by then; no_claim=none beyond protects.
test('selected lines are all finished, also when somebody chooses another note at once', async () => {
  // Arrange
  const fixture = await createFixture('Bread\nTea\nMilk')
  const { store } = fixture

  // Act
  const finishing = store.completeLines(0, 'Bread\nTea\nMilk'.length)
  const choosing = choose(store, CATEGORY_TWO)

  // Assert
  expect((await finishing).finished).toHaveLength(3)
  await choosing
  expect(await fixture.saved(CATEGORY_ONE)).toBe(
    '- [x] Bread\n- [x] Tea\n- [x] Milk',
  )
  expect(seen(store)).toEqual([CATEGORY_TWO, 'Destination writing'])
})

// Value: protects=letters for a chosen note into which another one has just gone; fails_when=the older list of main, which still shows the other category, takes the chosen note back there; no_claim=none beyond protects.
test('a chosen note stays open when main still shows the category that has gone into it', async () => {
  // Arrange: the first note is empty, and an agent merges the third one into it while the page waits for an answer
  const fixture = await createFixture('First', true, [], [], 3)
  const { store, worker, known } = fixture
  await store.completeAt(0)
  const { id } = store.lastFinish()!
  await choose(store, CATEGORY_THREE)
  type(store, 'Tea')
  await store.flush()
  let goOn = (): void => undefined
  const isLate = new Promise<void>((done) => (goOn = done))
  fixture.command.mockImplementationOnce(async (generation, command) => {
    await isLate
    return fixture.apply(generation, command)
  })
  const undoing = store.undo(id)
  await worker.call('command', {
    type: 'categoryDelete',
    commandId: randomUUID(),
    categoryId: CATEGORY_THREE,
    destinationId: CATEGORY_ONE,
  })
  known.set(
    CATEGORY_ONE,
    await worker.call('draft', { categoryId: CATEGORY_ONE }),
  )
  const visiting = choose(store, CATEGORY_TWO)

  // Act
  const choosing = choose(store, CATEGORY_ONE)
  type(store, '!')

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, '!Tea'])

  // Act
  goOn()
  await Promise.all([undoing, visiting, choosing])
  await store.flush()

  // Assert
  expect(seen(store)).toEqual([CATEGORY_ONE, '!Tea\nFirst'])
  expect(await fixture.saved(CATEGORY_ONE)).toBe('!Tea\nFirst')
})

// Value: protects=one line that stays one line; fails_when=the page dies while the disk refuses, somebody changes the note, and the next page shows the line as it was beside the one with the new letters; no_claim=the place of the line.
test('a changed line that the disk refused comes back once, also when an agent has written in the note since', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store, worker, host } = fixture
  refuse(fixture, 10)
  type(store, '!')
  expect(await store.flush()).toBe(false)
  store.disconnect()
  const { view } = await worker.call('appendTask', {
    operationId: randomUUID(),
    categoryId: CATEGORY_ONE,
    title: 'Agent line',
    accountId: null,
  })
  const before = await host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  const [, unsavedDrafts] = fixture.keepUnsaved.mock.lastCall!
  fixture.publish({ ...before, workspace: view, unsavedDrafts })
  const page = new DurableEditorStore(host)

  // Act
  await page.connect()

  // Assert
  expect(page.getSnapshot().text).toBe('- [ ] Agent line\nFirst!')
  page.disconnect()
})

// Value: protects=the letters of two notes that have become one, each line once; fails_when=the page dies before they are saved, and the next one shows a changed line also as it was before; no_claim=the place of the lines.
test('of two kept notes of one category, the second one does not bring back the line that the first one has changed', async () => {
  // Arrange: the note of a merged category was still one of its own when the page died
  const fixture = await createFixture('First')
  const before = await fixture.host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  const first = before.workspace.draft.rows[0]!
  const kept = {
    type: 'save' as const,
    categoryId: CATEGORY_ONE,
    baseRevision: before.workspace.draft.revision,
  }
  fixture.publish({
    ...before,
    unsavedDrafts: [
      {
        ...kept,
        commandId: randomUUID(),
        rows: [{ id: randomUUID(), text: 'First!' }],
        removedIds: [first.id],
      },
      {
        ...kept,
        commandId: randomUUID(),
        rows: [first, { id: randomUUID(), text: 'Tea' }],
        removedIds: [],
      },
    ],
  })
  const page = new DurableEditorStore(fixture.host)

  // Act
  await page.connect()
  await page.flush()

  // Assert
  expect(page.getSnapshot()).toMatchObject({
    text: 'First!\nTea',
    save: 'saved',
  })
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!\nTea')
  page.disconnect()
})

// Value: protects=letters that are saved by now; fails_when=main still has an older save of that line when the page dies, and the next page shows both; no_claim=none beyond protects.
test('a choice that saves the letters which the disk refused before ends what main has kept', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  refuse(fixture, 10)
  type(store, '!')
  await store.flush()
  expect(keptByMain(fixture)).toEqual([[CATEGORY_ONE, 'First!']])
  fixture.command.mockReset()

  // Act: the disk works again, and no flush comes after the choice
  type(store, '?')
  await choose(store, CATEGORY_TWO)

  // Assert
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!?')
  expect(keptByMain(fixture)).toEqual([])
})

// Value: protects=the letters of a page that died, which only main still has; fails_when=main hears that everything is saved and lets go of them while they only stand in the new page; no_claim=a page that never gets to read the note.
test('a file save says that all is saved only when the letters of the page before are on the disk too', async () => {
  // Arrange: the new page could not read the other note at its start
  const fixture = await createFixture('First')
  const before = await fixture.host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  fixture.publish({
    ...before,
    unsavedDrafts: [
      {
        type: 'save',
        commandId: randomUUID(),
        categoryId: CATEGORY_TWO,
        baseRevision: 0,
        rows: [{ id: randomUUID(), text: 'Destination writing Pay' }],
      },
    ],
  })
  const { draft } = fixture.host
  fixture.host.draft = async () => {
    throw new Error('The disk refuses to read')
  }
  const page = new DurableEditorStore(fixture.host)
  await page.connect()
  fixture.host.draft = draft
  fixture.store.disconnect()
  const whatIsSaved = new Promise<string>((done) => {
    fixture.replyFlush.mockImplementation(async (_request, saved) => {
      if (saved) done(await fixture.saved(CATEGORY_TWO))
      return true
    })
  })

  // Act
  fixture.requestFileFlush()

  // Assert
  expect(await whatIsSaved).toBe('Destination writing Pay')
  expect(keptByMain(fixture)).toEqual([])
  page.disconnect()
})

// Value: protects=letters that main refused because the note had changed, while the disk cannot be read either; fails_when=main does not have them when the page dies; no_claim=none beyond protects.
test('after a conflict that the page cannot solve, main has the letters of that note too', async () => {
  // Arrange: an agent has changed the note, and the disk does not read it
  const fixture = await createFixture('First')
  const { store } = fixture
  await choose(store, CATEGORY_TWO)
  await fixture.worker.call('appendTask', {
    operationId: randomUUID(),
    categoryId: CATEGORY_TWO,
    title: 'Agent line',
    accountId: null,
  })
  fixture.host.draft = async () => {
    throw new Error('The disk refuses to read')
  }
  type(store, ' Pay')
  await store.flush()

  // Act: another note is refused first
  await choose(store, CATEGORY_ONE)
  type(store, '!')
  refuse(fixture, 10)
  await store.flush()

  // Assert
  expect(keptByMain(fixture)).toEqual([
    [CATEGORY_ONE, 'First!'],
    [CATEGORY_TWO, 'Destination writing Pay'],
  ])
})

// Value: protects=the last letters before a new category; fails_when=they wait for a pause in the typing there, so that a crash takes them away; no_claim=none beyond protects.
test('letters of the note before are saved at once when a new category opens, also while somebody types on', async () => {
  // Arrange
  const fixture = await createFixture('First')
  const { store } = fixture
  type(store, '!')
  const command = newCategory('Ideas')
  await fixture.answerNow(command)

  // Act: no pause of 400 ms
  await store.categoryCommand(command)
  for (let letter = 0; letter < 10; letter++) {
    type(store, 'x')
    await new Promise((done) => setTimeout(done, 30))
  }

  // Assert
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
})

// Value: protects=writing that only main still has; fails_when=a page that cannot read its note says that all is saved, so that main throws it away at the exit, or puts it over letters that were typed there since; no_claim=how main keeps it.
test('a page that cannot read a note with unsaved letters says no to an exit, and brings them back as soon as it can', async () => {
  // Arrange: the disk does not even read the note
  const fixture = await createFixture('First')
  const before = await fixture.host.snapshot()
  if (before.phase !== 'ready') throw new Error('Workspace not prepared')
  fixture.publish({
    ...before,
    unsavedDrafts: [
      {
        type: 'save',
        commandId: randomUUID(),
        categoryId: CATEGORY_TWO,
        baseRevision: 0,
        rows: [{ id: randomUUID(), text: 'Destination writing Pay' }],
      },
    ],
  })
  const read = fixture.host.draft
  fixture.host.draft = async () => {
    throw new Error('The disk refuses to read')
  }
  const page = new DurableEditorStore(fixture.host)

  // Act / Assert
  await page.connect()
  expect(page.getSnapshot()).toMatchObject({ text: 'First', save: 'failed' })
  expect(await page.flush()).toBe(false)

  // Act: the writer opens the note while another command has no answer yet
  type(page, '!')
  const delivery = fixture.hold('save')
  void page.flush()
  await delivery.ready()
  const choosing = choose(page, CATEGORY_TWO)
  type(page, ' the rent')
  const atOnce = seen(page)
  delivery.release()
  await choosing
  fixture.host.draft = read

  // Assert
  expect(atOnce).toEqual([CATEGORY_TWO, 'Destination writing Pay the rent'])
  expect(await page.retry()).toBe(true)
  expect(await fixture.saved(CATEGORY_ONE)).toBe('First!')
  expect(await fixture.saved(CATEGORY_TWO)).toBe(
    'Destination writing Pay the rent',
  )
  expect(page.getSnapshot()).toMatchObject({ save: 'saved', error: null })
  page.disconnect()
})

// Value: protects=a line that was finished just before; fails_when=somebody types on before the answer, in a note with two equal lines above, such as empty ones, and the line is open again or comes back into the note; no_claim=letters typed into the line itself.
test.each([
  ['stays finished', false, 'One\n\nTwo\n\n- [x] Tea\nMilk'],
  ['stays away', true, 'One\n\nTwo\n\nMilk'],
])(
  'a line that was just finished %s when somebody types on below two empty lines at once',
  async (_what, clears, expected) => {
    // Arrange
    const fixture = await createFixture('One\n\nTwo\n\nTea', clears)
    const { store } = fixture
    const delivery = fixture.hold('complete')
    const finishing = store.completeAt(store.getSelection().start)
    await delivery.ready()

    // Act: a wrong letter too. Backspace does not say which of two equal lines it stands below.
    type(store, '\nMilkk')
    const { text } = store.getSnapshot()
    store.edit(text.slice(0, -1), { start: text.length, end: text.length })
    delivery.release()
    await finishing
    await store.flush()

    // Assert
    expect(seen(store)[1]).toBe(expected)
    expect(await fixture.saved(CATEGORY_ONE)).toBe(expected)
  },
)
