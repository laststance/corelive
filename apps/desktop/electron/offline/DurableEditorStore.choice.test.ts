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

import type { DurableEditorStore } from '../../renderer/editor/DurableEditorStore'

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
