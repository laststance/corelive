// @vitest-environment happy-dom
// The first line of a new person, and what stands around the note, on the real store and the real storage worker.
import '@testing-library/jest-dom/vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineDraftRecord,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import type { UserSettingsState } from '@corelive/desktop-contract/settings'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen as page,
  waitFor as waitForPage,
  within as lookInside,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest'

import { initializeDeviceWorkspace } from '../electron/offline/deviceWorkspaceFixture'
import {
  WorkspaceWorkerClient,
  WorkspaceWorkerError,
} from '../electron/offline/WorkspaceWorkerClient'

import { DurableEditorStore } from './editor/DurableEditorStore'
import { NativeEditor } from './NativeEditor'

const NO_ACCOUNT: OfflineSyncStatus = {
  state: 'local-only',
  waitingCount: 0,
  lastSyncedAt: null,
  boundEmail: null,
}
const cleanups: (() => Promise<void>)[] = []
/** What the storage worker of this test was asked. */
let asked: Mock<WorkspaceWorkerClient['call']> | null = null

/** Waits until the worker has answered everything, also what the editor asks because of an answer.
 * @returns How much it was asked until then.
 * @example await answers()
 */
async function answers(): Promise<number> {
  for (;;) {
    const results = asked?.mock.results ?? []
    const count = results.length
    await Promise.allSettled(results.map(({ value }) => value))
    await act(async () => new Promise((done) => setTimeout(done)))
    if ((asked?.mock.results.length ?? 0) === count) return count
  }
}

/** Gives a look at the page its one second again, as long as the worker was asked something in it.
 * A busy Mac can take longer than that for one answer. A test still fails when its answers have come.
 * @example await afterAnswers(async () => page.findByText('Saved on this Mac'))
 */
async function afterAnswers<Found>(look: () => Promise<Found>): Promise<Found> {
  for (;;) {
    const count = await answers()
    try {
      return await look()
    } catch (error) {
      if ((asked?.mock.results.length ?? 0) === count) throw error
    }
  }
}

/** The queries of Testing Library, whose `findBy…` waits for the worker.
 * @example const screen = waitingFor(page)
 */
const waitingFor = <Queries extends object>(queries: Queries): Queries =>
  new Proxy(queries, {
    get: (target, name) => {
      const query: unknown = Reflect.get(target, name)
      if (typeof query !== 'function' || !String(name).startsWith('find'))
        return query
      return async (...input: unknown[]): Promise<unknown> =>
        afterAnswers(async () => query(...input))
    },
  })
const screen = waitingFor(page)
const within = (element: HTMLElement) => waitingFor(lookInside(element))
const waitFor: typeof waitForPage = async (check, options) =>
  afterAnswers(async () => waitForPage(check, options))

beforeEach(() => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh')
})
afterEach(async () => {
  cleanup()
  asked = null
  vi.restoreAllMocks()
  // The worker ends before its folder goes, because it can still be saving.
  for (const each of cleanups.splice(0).reverse()) await each()
})

/** Opens LiveEditor on a new folder of this test; only main and its windows are replaced.
 * @example const { user, note } = await openEditor({ notes: { 1: 'Water the plants' } })
 */
async function openEditor({
  notes = {},
  settings,
  sync = NO_ACCOUNT,
  notesOnlyCategories,
}: {
  notes?: Record<number, string>
  settings?: Partial<UserSettingsState>
  sync?: OfflineSyncStatus
  notesOnlyCategories?: number[]
} = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'corelive-first-line-'))
  cleanups.push(async () => rm(directory, { recursive: true }))
  await initializeDeviceWorkspace(directory, {
    categoryCount: 2,
    notes,
    ...(settings ? { settings } : {}),
  })
  const worker = new WorkspaceWorkerClient({
    directory,
    ownerId: 'device',
    script: pathToFileURL(
      join(import.meta.dirname, '../electron/offline/workspace-worker.ts'),
    ),
    execArgv: ['--import', 'tsx'],
  })
  cleanups.push(async () => worker.close())
  asked = vi.spyOn(worker, 'call')
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 0,
    sync,
    workspace: await worker.call('open', null),
  }
  const listeners = new Set<(next: OfflineEditorSnapshot) => void>()
  const openDetails = new Set<(canClose: boolean) => void>()
  const finishRequests = new Set<() => void>()
  const command = vi.fn<OfflineEditorAPI['command']>(
    async (generation, input) => {
      try {
        const { writtenDraft, ...workspace } = await worker.call(
          'command',
          input,
        )
        known.set(writtenDraft.categoryId, writtenDraft)
        snapshot = { phase: 'ready', generation, sync, workspace }
        for (const listener of listeners) listener(snapshot)
        return {
          ok: true,
          generation,
          revision: workspace.revision,
          workspace,
          writtenDraft,
        }
      } catch (error) {
        return {
          ok: false,
          reason:
            error instanceof WorkspaceWorkerError
              ? error.reason
              : 'storage-failed',
        }
      }
    },
  )
  /** What the worker has said last about each note. A test cannot stand still for its thread, as the page does. */
  const known = new Map<string, OfflineDraftRecord>()
  for (const { id } of snapshot.workspace.categories)
    known.set(id, await worker.call('draft', { categoryId: id }))
  for (const number of notesOnlyCategories ?? [])
    await command(0, {
      type: 'categorySetNotesOnly',
      commandId: crypto.randomUUID(),
      categoryId: snapshot.workspace.categories[number - 1]?.id ?? '',
      notesOnly: true,
    })
  // The worker cannot answer while the test stands still, so a new category goes the usual way.
  const commandNow = vi.fn<OfflineEditorAPI['commandNow']>(() => null)
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () => snapshot,
    command,
    commandNow,
    draft: async (_generation, categoryId) =>
      worker.call('draft', { categoryId }),
    draftNow: (_generation, categoryId) => known.get(categoryId) ?? null,
    keepUnsaved: async () => undefined,
    retry: async () => undefined,
    details: async (_generation, offset, limit) =>
      worker.call('details', { offset, limit }),
    undoHistory: async (_generation, offset, limit, search) =>
      worker.call('undoHistory', { offset, limit, search }),
    finishedLine: async (_generation, completionId) =>
      worker.call('finishedLine', { completionId }),
    recoveryCopies: async (_generation, offset, limit) =>
      worker.call('recoveryCopies', { offset, limit }),
    year: async (_generation, query) => worker.call('finishedYear', query),
    yearDay: async (_generation, query) => worker.call('finishedDay', query),
    signIn: vi.fn(async () => undefined),
    openSettings: vi.fn(async () => undefined),
    openDocumentation: vi.fn(async () => undefined),
    showFiles: vi.fn(async () => undefined),
    syncDetails: async () => ({
      rows: [],
      history: [],
      migrationSummary: null,
      preservedBackups: [],
      dashboardOnlyCount: 0,
      recoveryCopyCount: 0,
    }),
    copyWriting: vi.fn(async () => true),
    export: async () => true,
    previewRecovery: async () => worker.call('previewRecovery', null),
    recover: async () => false,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onFlush: () => () => undefined,
    onShown: () => () => undefined,
    onFileOpened: () => () => undefined,
    onRevealed: () => () => undefined,
    onOpenYear: () => () => undefined,
    onOpenDetails: (listener) => {
      openDetails.add(listener)
      return () => openDetails.delete(listener)
    },
    onFinishLine: (listener) => {
      finishRequests.add(listener)
      return () => finishRequests.delete(listener)
    },
    replyFlush: async () => true,
  }
  const setOpacity = vi.fn(async () => undefined)
  const api: LiveEditorAPI = {
    workspace: host,
    window: {
      close: async () => undefined,
      getOpacity: async () => 0.9,
      setOpacity,
      getShortcut: async () => 'Alt+Space',
      getBounds: async () => null,
      setBounds: async () => undefined,
    },
    update: {
      read: async () => null,
      download: async () => true,
      restart: async () => true,
      dismiss: async () => undefined,
      onChanged: () => () => undefined,
    },
    place: {
      read: async () => ({ needsMove: false, isMoving: false, message: null }),
      move: async () => undefined,
      onChanged: () => () => undefined,
    },
    spaces: {
      getVisibleOnAllWorkspaces: async () => false,
      setVisibleOnAllWorkspaces: async (enabled) => enabled,
    },
  }
  const store = new DurableEditorStore(host)
  cleanups.push(async () => store.disconnect())
  render(<NativeEditor api={api} store={store} />)
  const note = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  await waitFor(() => expect(note).toHaveFocus())
  return {
    note,
    host,
    command,
    commandNow,
    setOpacity,
    user: userEvent.setup(),
    /** Main tells the window that the time of the Undo button is over. */
    endUndoTime: (): void => {
      if (snapshot.phase !== 'ready') throw new Error('The notes are open')
      snapshot = {
        ...snapshot,
        workspace: { ...snapshot.workspace, recentUndo: [] },
      }
      act(() => {
        for (const listener of listeners) listener(snapshot)
      })
    },
    /** Main says that Edit ▸ Finish the Line was chosen. */
    chooseFinishLine: (): void => {
      for (const listener of finishRequests) listener()
    },
    /** Main says that View ▸ Details was chosen, with its key in the window in front. */
    openDetails: (canClose: boolean): void => {
      for (const listener of openDetails) listener(canClose)
    },
    /** The line below the note, with its button. */
    line: (): HTMLElement => screen.getByRole('contentinfo'),
  }
}

/** Presses "Finish again" as soon as it is on. A command that still runs turns it off for a moment.
 * @example await finishAgain(user)
 */
async function finishAgain(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  const button = await screen.findByRole('button', { name: 'Finish again' })
  await waitFor(() => expect(button).toBeEnabled())
  await user.click(button)
}

/** Lets main take a command, and keeps its answer back.
 * @returns Gives all answers.
 * @example const letIn = holdAnswers(command)
 */
function holdAnswers(command: Mock<OfflineEditorAPI['command']>): () => void {
  const answer = command.getMockImplementation()
  let letIn = (): void => undefined
  const wait = new Promise<void>((done) => {
    letIn = done
  })
  command.mockImplementation(async (...input) => {
    await wait
    if (!answer) throw new Error('The worker answers')
    return answer(...input)
  })
  return letIn
}

/** Reads the words of an element that can be seen. Parts of the save line stay in the page while they are hidden.
 * @example seenWords(line()) // => 'Finished 17:05Undo⌘Z'
 */
function seenWords(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement
  for (const part of copy.querySelectorAll('[hidden]')) part.remove()
  return copy.textContent.replace(/\s+/g, ' ').trim()
}

// Value: protects=a new person learns one key at a time, where it is needed; fails_when=the key is only in the empty note, a hint
// stays after its key was used, or somebody closes the window without having read how it comes back; no_claim=the look.
test('the line below the note teaches the key for the first line, then where the line is, then the key of the window', async () => {
  // Arrange
  const { user, line, note, endUndoTime } = await openEditor()
  expect(note).toHaveAttribute(
    'placeholder',
    'Write one thing, such as “Call the dentist”.\nWhen it is done, press ⌘ return. You find it in Your year.',
  )
  expect(seenWords(line())).toMatch(
    /^Your writing stays on this Mac⌥ space shows and hides this window/,
  )

  // Act
  await user.keyboard('Water the plants')

  // Assert
  expect(line()).toHaveTextContent('Finish the line⌘ return')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  const first =
    /^Finished\. It is in Your year, under today\.⌥ space brings this window backUndo⌘Z$/
  await waitFor(() => expect(seenWords(line())).toMatch(first))
  expect(note).toHaveValue('- [x] Water the plants')

  // Act: nothing leaves by itself.
  endUndoTime()

  // Assert
  await waitFor(() => expect(seenWords(line())).toMatch(first))

  // Act
  await user.keyboard('{End}{Enter}')

  // Assert
  expect(line()).toHaveTextContent('⌥ space shows and hides this window')

  // Act
  await user.keyboard('One{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() =>
    expect(seenWords(line())).toMatch(/^Finished \d\d:\d\dUndo⌘Z$/),
  )
}, 20_000)

// Value: protects=the way from the first finished line to the year, also for somebody who looked there before; fails_when=the sentence has no link, or an early look at the empty year takes it away; no_claim=what Your year shows.
test('the first finished line leads to Your year, also after a look at the empty one', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.click(screen.getByRole('button', { name: 'Your year' }))
  await user.click(await screen.findByRole('button', { name: 'Back to note' }))
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))

  // Act
  await user.click(
    await within(line()).findByRole('button', { name: 'Your year' }),
  )

  // Assert
  const year = await screen.findByRole('region', { name: 'Your year' })
  expect(await within(year).findByText('Water the plants')).toBeVisible()
})

/** Puts the caret at a place, and tells the page so, which the test DOM does not.
 * @example moveCaret(note, 7)
 */
function moveCaret(note: HTMLTextAreaElement, place: number): void {
  act(() => {
    note.setSelectionRange(place, place)
    document.dispatchEvent(new Event('selectionchange'))
  })
}

// Value: protects=knowing what can be done with the line where the caret is; fails_when=an old line says nothing, its Undo opens another one, or Undo stays when the caret is elsewhere; no_claim=the clock of the Mac.
test('the line below the note says when the line with the caret was finished, also days later, and Undo opens that line', async () => {
  // Arrange: one line of December 29, and one of this moment.
  const { user, note, line, host } = await openEditor({
    notes: { 1: 'Pay the rent\nCall Ada\nRead' },
  })
  for (const [index, completedAt] of [
    new Date(2026, 11, 29, 12).getTime(),
    Date.now(),
  ].entries()) {
    const { workspace } = (await host.snapshot()) as Extract<
      OfflineEditorSnapshot,
      { phase: 'ready' }
    >
    await act(async () =>
      host.command(0, {
        type: 'complete',
        commandId: crypto.randomUUID(),
        completionId: crypto.randomUUID(),
        categoryId: workspace.selectedCategoryId,
        baseRevision: workspace.draft.revision,
        rowId: workspace.draft.rows[index]!.id,
        completedAt,
        timezone: 'Asia/Tokyo',
      }),
    )
  }
  expect(note).toHaveValue('- [x] Pay the rent\n- [x] Call Ada\nRead')

  // Act and assert: the open line, the one of today, and the old one
  moveCaret(note, note.value.length)
  expect(seenWords(line())).toMatch(/Finish the line⌘ return$/)
  moveCaret(note, 30)
  await waitFor(() =>
    expect(seenWords(line())).toMatch(/^Finished \d\d:\d\dUndo$/),
  )
  moveCaret(note, 8)
  await waitFor(() =>
    expect(seenWords(line())).toMatch(
      /^Finished on Tuesday, December 29, 2026Undo$/,
    ),
  )

  // Act
  await user.click(within(line()).getByRole('button', { name: 'Undo' }))

  // Assert
  await waitFor(() =>
    expect(note).toHaveValue('Pay the rent\n- [x] Call Ada\nRead'),
  )
  expect(note).toHaveFocus()
})

// Value: protects=Undo for a line that leaves the note; fails_when=nothing says that it is finished, because no line in the note can; no_claim=how long it stays in the note before.
test('with "Clear finished lines", Undo stands below the note until somebody goes on', async () => {
  // Arrange
  const { user, note, line, endUndoTime } = await openEditor({
    notes: { 1: 'Pay the rent\nRead' },
    settings: { liveEditorClearOnComplete: true, liveEditorClearDelayMs: 0 },
  })
  moveCaret(note, 3)

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Read'))
  endUndoTime()
  expect(
    await within(line()).findByRole('button', { name: /^Undo/ }),
  ).toBeVisible()

  // Act
  moveCaret(note, 2)

  // Assert
  await waitFor(() =>
    expect(seenWords(line())).toMatch(/Finish the line⌘ return$/),
  )
})

// Value: protects=the key that everybody presses after a mistake; fails_when=Command+Z does nothing after a finish, or
// takes back the finish while the writer meant the letters typed since; no_claim=the undo of letters, which is the browser's own.
test('Command+Z takes back the line that was just finished, and leaves it alone after more typing', async () => {
  // Arrange
  const { user, note, line, command } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await within(line()).findByRole('button', { name: /^Undo/ })

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  expect(note).toHaveFocus()
  expect(line()).toHaveTextContent('The line is open again.')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await within(line()).findByRole('button', { name: /^Undo/ })
  await user.keyboard('{End}!')
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  expect(
    command.mock.calls.filter(([, { type }]) => type === 'undo'),
  ).toHaveLength(1)
  expect(note.value).toContain('- [x] Water the plants')
})

// Value: protects=Undo beside its message, and the note after it; fails_when=the button is gone from the line, or its press
// drops the focus on the page; no_claim=the place of the caret.
test('Undo below the note brings the line back and the writer goes on typing', async () => {
  // Arrange
  const { user, note, line } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')

  // Act
  await user.click(await within(line()).findByRole('button', { name: /^Undo/ }))

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  expect(note).toHaveFocus()
})

// Value: protects=Undo for a writer who turned the line off; fails_when=it goes away with the line; no_claim=the look.
test('with the line below the note turned off, Undo stands in the row above', async () => {
  // Arrange
  const { user, note } = await openEditor({
    settings: { liveEditorShowStatusBar: false },
  })
  expect(screen.queryByRole('contentinfo')).toBeNull()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')

  // Act
  await user.click(
    await within(screen.getByRole('banner')).findByRole('button', {
      name: 'Undo',
    }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
})

// Value: protects=knowing that writing is at risk; fails_when="Finished" or a hint hides it, or its two ways out are only in Details; no_claim=what makes a disk fail.
test('a failed save comes before every other message, with Retry and Copy writing beside it', async () => {
  // Arrange
  const { user, line, command, host } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await within(line()).findByRole('button', { name: /^Undo/ })
  command.mockResolvedValue({ ok: false, reason: 'storage-failed' })

  // Act
  await user.keyboard('{End}{Enter}Call the dentist')

  // Assert
  await within(line()).findByText('Not saved on this Mac')
  expect(line()).not.toHaveTextContent('Finished')
  expect(within(line()).getByRole('button', { name: 'Retry' })).toBeVisible()

  // Act
  await user.click(within(line()).getByRole('button', { name: 'Copy writing' }))

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent('Copied'))
  expect(line()).toHaveTextContent('Not saved on this Mac')
  expect(host.copyWriting).toHaveBeenCalledWith(
    0,
    '- [x] Water the plants\nCall the dentist',
  )
})

// Value: protects=no account means no word about one; fails_when=Details speaks of syncing or lists a line twice; no_claim=the look.
test('on a Mac without an account, Details lists the finished line once and does not speak of syncing', async () => {
  // Arrange
  const { user } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  const details = await screen.findByRole('region', { name: 'Details' })
  expect(await within(details).findByText('Today')).toBeVisible()
  expect(within(details).getAllByText('Water the plants')).toHaveLength(1)
  expect(details).not.toHaveTextContent(/sync|account|Dashboard/i)
})

// Value: protects=knowing which lines CoreLive Dashboard does not have yet; fails_when=nothing says so, or the line stands there twice; no_claim=what sends them.
test('with an account, a line that waits says so in its own row, and an opened one in a sentence', async () => {
  // Arrange
  const { user, note } = await openEditor({
    sync: {
      state: 'waiting',
      waitingCount: 1,
      lastSyncedAt: null,
      boundEmail: 'owner@example.com',
    },
  })
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  const details = await screen.findByRole('region', { name: 'Details' })
  const row = (await within(details).findByText('Water the plants')).closest(
    'li',
  )
  expect(row).toHaveTextContent(/ · Waits to sync/)
  expect(
    within(details)
      .getAllByRole('heading', { level: 3 })
      .map(({ textContent }) => textContent),
  ).toEqual(['Finished lines'])
  expect(within(details).getAllByText('Water the plants')).toHaveLength(1)
})

// Value: protects=the settings that left the header; fails_when=one of them, or the way to all others, is not behind ⋯; no_claim=what main does with them.
test('"Options and help" changes the opacity and opens Settings', async () => {
  // Arrange
  const { user, setOpacity, host } = await openEditor()

  // Act
  await user.click(screen.getByRole('button', { name: 'Options and help' }))
  const options = screen.getByRole('dialog', { name: 'Options and help' })
  within(options).getByRole('slider', { name: 'Window opacity' }).focus()
  await user.keyboard('{ArrowRight}')

  // Assert
  await waitFor(() => expect(setOpacity).toHaveBeenLastCalledWith(0.95))
  expect(
    within(options).getByRole('switch', { name: 'Show on all desktops' }),
  ).not.toBeChecked()

  // Act
  await user.click(within(options).getByRole('button', { name: /^Settings…/ }))

  // Assert
  expect(host.openSettings).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog', { name: 'Options and help' })).toBeNull()
})

// Value: protects=a mark that needs no knowledge of Markdown, over text that stays as it is; fails_when=the text changes, or
// the mark hides the letters that the caret is in; no_claim=that the mark covers the letters, which was checked in a browser.
test('a finished line shows a check mark over "- [x]", which steps aside for the caret', async () => {
  // Arrange
  const { note } = await openEditor({
    notes: { 1: '- [x] Water the plants\n  - [x] Call the dentist\nIdeas' },
  })
  const marks = (): string[] =>
    [...document.querySelectorAll('[data-finished-check]')].map(
      ({ textContent }) => textContent,
    )
  act(() => note.setSelectionRange(note.value.length, note.value.length))
  document.dispatchEvent(new Event('selectionchange'))
  await waitFor(() => expect(marks()).toEqual(['- [x] ', '- [x] ']))

  // Act
  act(() => {
    note.setSelectionRange(3, 3)
    document.dispatchEvent(new Event('selectionchange'))
  })

  // Assert
  await waitFor(() => expect(marks()).toHaveLength(1))
  expect(note).toHaveValue(
    '- [x] Water the plants\n  - [x] Call the dentist\nIdeas',
  )
})

/** The words of the finished lines that this Mac has, the newest first. */
const finishedWords = async (host: OfflineEditorAPI): Promise<string[]> =>
  (await host.undoHistory(0, 0, 20, '')).completions.map(({ title }) => title)

// Value: protects=the record of what was done; fails_when=new words in a finished line change its record, or Undo takes them for the old ones; no_claim=other ways to change a line, which were compared with 0.34.0.
test('new words in a finished line leave its record alone, and the check mark of that line is only a picture', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Pay teh rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay teh rent'))

  // Act
  act(() => note.setSelectionRange(13, 13))
  await user.keyboard('{Backspace}{Backspace}he')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  expect(
    screen.queryByRole('button', { name: /^Open the line again/ }),
  ).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Details' }))
  await screen.findByText('Pay teh rent')
  expect(await finishedWords(host)).toEqual(['Pay teh rent'])
})

// Value: protects=a line of the past from somebody who only tidies the note; fails_when=letters that are deleted one by one shorten
// the record too; no_claim=none beyond protects.
test('a finished line that is deleted letter by letter keeps its words in Details', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Run{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Run'))

  // Act
  await user.keyboard('{Backspace}{Backspace}')
  await new Promise((resolve) => setTimeout(resolve, 600))
  await user.keyboard('{Backspace}')
  await waitFor(() => expect(note).toHaveValue('- [x] '))
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  expect(await screen.findByText('Run')).toBeVisible()
  expect(await finishedWords(host)).toEqual(['Run'])
})

// Value: protects=no promise that a key finishes a line where it does not; fails_when=the hint stands in a category for notes; no_claim=the key itself, see editorInput.test.tsx.
test('a category for notes gives no hint about finishing a line', async () => {
  // Arrange
  const { user, line } = await openEditor({ notesOnlyCategories: [1] })

  // Act
  await user.keyboard('A long thought')

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent(/^Saved on this Mac$/), {
    timeout: 3000,
  })
})

// Value: protects=a line below the note that does not blink with each word; fails_when=it says "Saved" in a short rest between
// two words, or it reads each save aloud; no_claim=when the writing is on the disk.
test('while somebody types with short rests, the line below the note goes on saying that it saves', async () => {
  // Arrange
  const { user, line } = await openEditor()
  const said = new Set<string>()
  await user.keyboard('One')
  await waitFor(() => expect(line()).toHaveTextContent('Saving on this Mac…'))
  const watch = new MutationObserver(() =>
    said.add(screen.getByLabelText('Writing status').textContent),
  )
  watch.observe(line(), { childList: true, characterData: true, subtree: true })

  // Act
  for (const word of [' two', ' three', ' four']) {
    await new Promise((resolve) => setTimeout(resolve, 600))
    await user.keyboard(word)
  }

  // Assert
  watch.disconnect()
  expect([...said].filter((text) => text !== 'Saving on this Mac…')).toEqual([])
  expect(screen.getByLabelText('Writing status')).toHaveAttribute(
    'aria-live',
    'off',
  )
  await waitFor(() => expect(line()).toHaveTextContent('Saved on this Mac'), {
    timeout: 3000,
  })
})

// Value: protects=a menu that somebody opens right after another one; fails_when=the first one takes the focus when it has faded out,
// and the second one closes; no_claim=the fading itself, which the test DOM lacks.
test('a menu stays open when it was opened while another one closes', async () => {
  // Arrange
  const { user } = await openEditor()
  await user.click(screen.getByRole('button', { name: 'Options and help' }))

  // Act
  await user.click(screen.getByRole('combobox', { name: /^Writing category/ }))

  // Assert
  expect(await screen.findByText('New category…')).toBeVisible()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(screen.getByText('New category…')).toBeVisible()
})

// Value: protects=each letter that somebody writes after a look into a menu; fails_when=the focus stays on its button, where letters are lost and a space opens the menu again; no_claim=the keys of macOS.
test.each([
  {
    what: 'Escape in "Options and help"',
    menu: 'Options and help',
    close: '{Escape}',
  },
  {
    what: 'Escape in the menu of categories',
    menu: 'Writing category: General',
    close: '{Escape}',
  },
  {
    what: 'the category that is open already',
    menu: 'Writing category: General',
    close: '{Enter}',
  },
])(
  'after $what, letters and spaces go to the caret of the note',
  async ({ menu, close }) => {
    // Arrange
    const { user, note } = await openEditor({ notes: { 1: 'Buy stamps' } })
    act(() => note.setSelectionRange(4, 4))
    await user.click(screen.getByLabelText(menu))
    await waitFor(() => expect(note).not.toHaveFocus())

    // Act: at once, while the menu still fades out.
    await user.keyboard(`${close}two `)

    // Assert
    expect(note).toHaveValue('Buy two stamps')
    expect(note).toHaveFocus()
  },
)

// Value: protects=each letter that somebody writes while the focus is on a button; fails_when=it is lost there; no_claim=Space and Return, which press a button that the Tab key reached.
test('a letter on a button goes into the note, and Space and Return press the button', async () => {
  // Arrange
  const { user, note } = await openEditor({ notes: { 1: 'Buy' } })
  const details = screen.getByRole('button', { name: 'Details' })

  // Act
  act(() => details.focus())
  await user.keyboard('s')

  // Assert
  expect(note).toHaveValue('Buys')
  expect(note).toHaveFocus()

  // Act
  act(() => details.focus())
  await user.keyboard(' ')

  // Assert
  expect(await screen.findByRole('region', { name: 'Details' })).toBeVisible()
  expect(note).toHaveValue('Buys')
})

// Value: protects=words that are selected in the note; fails_when=a letter that is typed on a button replaces them; no_claim=a letter in the note, which replaces a selection as everywhere.
test('a letter on a button stands behind the words that are selected in the note', async () => {
  // Arrange
  const { user, note } = await openEditor({ notes: { 1: 'Keep it' } })
  act(() => note.setSelectionRange(0, 4))
  act(() => screen.getByRole('button', { name: 'Details' }).focus())

  // Act
  await user.keyboard('s')

  // Assert
  expect(note).toHaveValue('Keeps it')
})

// Value: protects=the caret of somebody who presses a button with the pointer; fails_when=the button takes the focus, so that the next Space or Return presses it again; no_claim=which button is pressed.
test('a press of the pointer on a button leaves the caret in the note', async () => {
  // Arrange
  const { user, note, line } = await openEditor({ notes: { 1: 'Buy milk' } })
  act(() => note.setSelectionRange(8, 8))

  // Act: pressed, but let go beside the button.
  await user.pointer([
    { keys: '[MouseLeft>]', target: within(line()).getByRole('button') },
    { target: note },
    { keys: '[/MouseLeft]' },
  ])
  await user.keyboard(' today')

  // Assert
  expect(note).toHaveValue('Buy milk today')
})

// Value: protects=Escape in a view; fails_when=it does nothing because the focus is on a button above the view; no_claim=Escape in a dialog or in the search, which have tests of their own.
test.each(['Details', 'Your year'])(
  'Escape leaves "%s" also after Escape in the menu above it',
  async (view) => {
    // Arrange
    const { user, note } = await openEditor()
    await user.click(screen.getByRole('button', { name: view }))
    await user.click(screen.getByRole('button', { name: 'Options and help' }))
    await screen.findByRole('dialog', { name: 'Options and help' })

    // Act
    await user.keyboard('{Escape}')

    // Assert
    expect(screen.getByRole('region', { name: view })).toBeVisible()
    expect(screen.getByRole('heading', { name: view })).toHaveFocus()

    // Act
    await user.keyboard('{Escape}x')

    // Assert
    expect(screen.queryByRole('region', { name: view })).toBeNull()
    expect(note).toHaveValue('x')
  },
)

// Value: protects=lines that somebody cannot see; fails_when=Edit ▸ Finish the Line finishes the line with the caret while Details covers the note, or a category form is open; no_claim=the item itself.
test('Edit ▸ Finish the Line finishes the line with the caret, and nothing behind a view or a menu', async () => {
  // Arrange
  const { user, note, chooseFinishLine, host } = await openEditor({
    notes: { 1: 'Pay the rent\nRead' },
  })
  act(() => note.setSelectionRange(3, 3))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  await screen.findByRole('region', { name: 'Details' })

  // Act
  act(() => chooseFinishLine())
  await user.click(screen.getByRole('button', { name: 'Back to note' }))
  await user.click(screen.getByRole('button', { name: 'Options and help' }))
  act(() => chooseFinishLine())
  await user.keyboard('{Escape}')
  await act(async () => new Promise((done) => setTimeout(done, 100)))

  // Assert
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(0)

  // Act
  act(() => chooseFinishLine())

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent\nRead'))
  expect(note).toHaveFocus()
})

// Value: protects=the letters and the finish that follow a choice, and the note that somebody leaves; fails_when=the chosen note is not there before the next key, or a finish reaches the note before; no_claim=the keys of the real page, see switching.test.ts.
test('from the choice of another category on, letters and a finish go into its note, before main has answered', async () => {
  // Arrange
  const { user, note, chooseFinishLine, host, command } = await openEditor({
    notes: { 1: 'Call Ada', 2: 'Book' },
  })
  const letIn = holdAnswers(command)
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))

  // Act
  await user.click(await screen.findByRole('option', { name: 'Category 2' }))

  // Assert
  expect(note).toBeEnabled()
  expect(note).toHaveFocus()
  expect(note).toHaveValue('Book')
  expect(
    screen.getByRole('combobox', { name: 'Writing category: Category 2' }),
  ).toBeVisible()

  // Act
  await user.keyboard(' a table')
  act(() => chooseFinishLine())
  act(() => letIn())

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Book a table'))
  expect(
    (await host.undoHistory(0, 0, 20, '')).completions.map(
      ({ title }) => title,
    ),
  ).toEqual(['Book a table'])
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: 'General' }))
  expect(note).toHaveValue('Call Ada')
})

// Value: protects=letters, a paste and the limit of a note right after a choice; fails_when=the field has the limit of the note before, so that letters that fit are refused, or a paste between two letters is gone; no_claim=the pasteboard of the Mac.
test('right after a choice, a paste and the last letters that fit are in the chosen note', async () => {
  // Arrange: a full note is open, and one with room for 10 letters is chosen
  const { user, note, command, line } = await openEditor({
    notes: { 1: 'x'.repeat(51_000), 2: 'y'.repeat(50_990) },
  })
  expect(note.maxLength).toBe(51_000)
  const letIn = holdAnswers(command)
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: 'Category 2' }))

  // Act
  await user.keyboard('ab')
  await user.paste('pasted')
  await user.keyboard('cd')
  act(() => letIn())

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent('Saved on this Mac'))
  expect(note.value.slice(50_990)).toBe('abpastedcd')
})

// Value: protects=a word that somebody begins with an input method while the page waits for main (#484); fails_when=the name has the focus in that time, because Chromium then never says that the word has ended, or a refusal closes the form or leaves the focus in the note, where the next letters do not belong; no_claim=the input method, which only real keys can show.
test.each([
  {
    answer: 'refuses the name',
    result: { ok: false, reason: 'name-taken-local' } as const,
    message: /There is a category called Garden/,
  },
  { answer: 'does not answer in time', result: null, message: null },
])(
  'the note has the focus while the page waits for a new category, and the name has it again when main $answer',
  async ({ result, message }) => {
    // Arrange
    const { user, note, command, commandNow } = await openEditor({
      notes: { 1: 'Keep this' },
    })
    note.setSelectionRange(4, 4)
    fireEvent.select(note)
    let focusMeanwhile: Element | null = null
    commandNow.mockImplementation(() => {
      focusMeanwhile = document.activeElement
      return result
    })
    holdAnswers(command)
    await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
    await user.click(
      await screen.findByRole('option', { name: 'New category…' }),
    )
    const name = await screen.findByRole<HTMLInputElement>('textbox', {
      name: 'Name',
    })
    await user.type(name, 'Garden')

    // Act
    await user.keyboard('{Enter}')

    // Assert
    expect(focusMeanwhile).toBe(note)
    expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name)
    if (message) expect(await screen.findByText(message)).toBeVisible()
    expect(name).toHaveFocus()
    expect(name.selectionStart).toBe(6)

    // Act
    await user.keyboard('s')

    // Assert
    expect(name).toHaveValue('Gardens')
    expect(note).toHaveValue('Keep this')
    expect(note.selectionStart).toBe(4)
  },
)

// Value: protects=letters that come while the open category is being deleted; fails_when=they go nowhere, or stay in a note that is gone; no_claim=where the writing of the deleted note goes.
test('letters that come while the open category is being deleted go with its writing', async () => {
  // Arrange
  const { user, note, command } = await openEditor({
    notes: { 1: 'Call Ada', 2: 'Book' },
  })
  const openMenu = async (): Promise<void> =>
    user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await openMenu()
  await user.click(await screen.findByRole('option', { name: 'Category 2' }))
  await waitFor(() => expect(note).toHaveValue('Book'))
  await openMenu()
  await user.click(
    await screen.findByRole('option', { name: /Manage categories/ }),
  )
  await user.click(await screen.findByRole('button', { name: 'Category 2' }))
  await user.selectOptions(
    screen.getByRole('combobox', { name: /Move/ }),
    'General',
  )
  const letIn = holdAnswers(command)
  await user.click(screen.getByRole('button', { name: 'Delete category' }))

  // Act
  await user.keyboard('{Escape} a table')

  // Assert
  expect(note).toHaveFocus()
  expect(note).toHaveValue('Book a table')

  // Act
  act(() => letIn())

  // Assert
  await waitFor(() => expect(note).toHaveValue('Call Ada\n\nBook a table'))
  expect(
    screen.getByRole('combobox', { name: 'Writing category: General' }),
  ).toBeVisible()
})

// Value: protects=the line that comes under the same button after Undo; fails_when=the second half of a double-click opens it too; no_claim=the button below the note, which has the same rule.
test('the second half of a double-click on Undo in the row above opens nothing', async () => {
  // Arrange
  const { user, note, command } = await openEditor({
    settings: { liveEditorShowStatusBar: false },
  })
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  const undo = await screen.findByRole('button', { name: 'Undo' })

  // Act
  fireEvent.click(undo, { detail: 2 })
  await act(async () => new Promise((done) => setTimeout(done, 100)))

  // Assert
  expect(command.mock.calls.map(([, { type }]) => type)).not.toContain('undo')

  // Act
  fireEvent.click(undo, { detail: 1 })

  // Assert
  await waitFor(() => expect(note).toHaveValue('Pay the rent'))
})

// Value: protects=help for somebody who has no idea what a line is for; fails_when=the only way to it is in Settings; no_claim=the page that opens.
test('"Help" in the window options opens the documentation', async () => {
  // Arrange
  const { user, host } = await openEditor()
  await user.click(screen.getByRole('button', { name: 'Options and help' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Help' }))

  // Assert
  expect(host.openDocumentation).toHaveBeenCalledOnce()
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Options and help' }),
    ).toBeNull(),
  )
})

// Value: protects=going on at the end after a restart; fails_when=the first letters land in the oldest line; no_claim=what is in sight, which was checked in a browser.
test.each([
  { kind: 'a list of lines', notesOnlyCategories: [], caret: 24 },
  { kind: 'a text for notes', notesOnlyCategories: [1], caret: 0 },
])('$kind opens with the caret at $caret', async (each) => {
  // Arrange / Act
  const { note } = await openEditor({
    notes: { 1: 'Buy milk\nCall the dentist'.slice(0, 24) },
    notesOnlyCategories: each.notesOnlyCategories,
  })

  // Assert
  expect(note.selectionStart).toBe(each.caret)
})

// Value: protects=knowing why a key did nothing; fails_when=Command+Enter stays silent; no_claim=how long the answer stays.
test('Command+Enter on an empty or a finished line says why nothing happened', async () => {
  // Arrange
  const { user, line, note } = await openEditor()

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(line()).toHaveTextContent('Write a line first.')

  // Act
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(line()).toHaveTextContent('This line is finished already.')
})

// Value: protects=finishing a line without the key; fails_when=the button does nothing or takes the caret away; no_claim=touch screens, which have a button of their own.
test('"Finish the line" finishes the line with the caret', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.keyboard('Water the plants')

  // Act
  await user.click(
    within(line()).getByRole('button', { name: /^Finish the line/ }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  expect(note).toHaveFocus()
})

// Value: protects=changing one's mind twice; fails_when=Shift+Command+Z leaves the line open; no_claim=the redo of letters, which is the browser's own.
test('Shift+Command+Z finishes the line again that Command+Z took back', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await within(line()).findByRole('button', { name: /^Undo/ })
  await user.keyboard('{Meta>}z{/Meta}')
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  await within(line()).findByText('The line is open again.')

  // Act
  await user.keyboard('{Meta>}{Shift>}Z{/Shift}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
})

// Value: protects=the key at the moment it is needed again; fails_when=somebody who types the second line at once sees only Undo; no_claim=how long the message about the first line stays otherwise.
test('the second line has the key beside it at once', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await within(line()).findByRole('button', { name: /^Undo/ })

  // Act
  await user.keyboard('{End}{Enter}Call the dentist')

  // Assert
  expect(note).toHaveValue('- [x] Water the plants\nCall the dentist')
  expect(line()).toHaveTextContent('Finish the line⌘ return')
})

// Value: protects=Command+Z for typed words; fails_when=React has a default text to write into the field after each letter, which leaves the browser single letters to take back; no_claim=the undo itself, which was tried in Chromium.
test('the text of the note belongs to the browser and not to React', async () => {
  // Arrange / Act
  const { user, note } = await openEditor({ notes: { 1: 'Buy milk' } })
  await user.keyboard(' and bread')

  // Assert
  expect(note).toHaveValue('Buy milk and bread')
  expect(note.defaultValue).toBe('')
})

// Value: protects=finishing a few lines in one go; fails_when=only the first selected line is finished, or a line outside the selection is; no_claim=lines that are typed meanwhile.
test('Command+Enter finishes every open line that is selected, and Command+Z takes them back one by one', async () => {
  // Arrange
  const { user, note, line } = await openEditor({
    notes: { 1: 'Buy milk\n- [x] Call home\nPay the rent\nRead' },
  })
  act(() => note.setSelectionRange(3, 30))

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() =>
    expect(note).toHaveValue(
      '- [x] Buy milk\n- [x] Call home\n- [x] Pay the rent\nRead',
    ),
  )

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() =>
    expect(note).toHaveValue(
      '- [x] Buy milk\n- [x] Call home\nPay the rent\nRead',
    ),
  )

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() =>
    expect(note).toHaveValue('Buy milk\n- [x] Call home\nPay the rent\nRead'),
  )

  // Act
  act(() => note.setSelectionRange(10, 14))
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(
    await within(line()).findByText('There is no open line in the selection.'),
  ).toBeVisible()
})

// Value: protects=a button that does what it says; fails_when=it answers that there is no line although one is open; no_claim=which line the key takes: always the one with the caret.
test('"Finish the line" takes the open line above when the caret stands on an empty one', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.keyboard('Water the plants{Enter}')

  // Act
  await user.click(
    within(line()).getByRole('button', { name: /^Finish the line/ }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants\n'))
})

// Value: protects=finding an old line among hundreds; fails_when=the search leaves other lines in, or the way back to all lines is lost; no_claim=lines in the archive, see WorkspaceArchive.test.ts.
test('Details finds a finished line by its words, and Escape in the field shows all again', async () => {
  // Arrange: more lines than one page holds.
  const rows = [...Array.from({ length: 20 }, (_, n) => `Task ${n}`), 'Rent']
  const { user, note } = await openEditor({ notes: { 1: rows.join('\n') } })
  act(() => note.setSelectionRange(0, note.value.length))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note.value).toContain('- [x] Rent'), {
    timeout: 15_000,
  })
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  const field = await within(details).findByRole('searchbox', {
    name: 'Search finished lines',
  })

  // Act
  await user.type(field, 'rent')

  // Assert
  expect(
    await within(details).findByText('1 finished line for “rent”.'),
  ).toBeVisible()
  expect(within(details).getByText('Rent')).toBeVisible()
  expect(within(details).queryByText('Task 3')).toBeNull()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(await within(details).findByText('Task 3')).toBeVisible()
  expect(details).toBeVisible()
  expect(field).toHaveFocus()
}, 40_000)

// Value: protects=knowing why Settings did not open; fails_when=the menu closes and the reason is nowhere; no_claim=why it did not open.
test('"Settings…" that does not open says so beside the button', async () => {
  // Arrange
  const { user, host } = await openEditor()
  vi.mocked(host.openSettings).mockRejectedValueOnce(new Error('No window'))
  await user.click(screen.getByRole('button', { name: 'Options and help' }))
  const options = screen.getByRole('dialog', { name: 'Options and help' })

  // Act
  await user.click(within(options).getByRole('button', { name: /^Settings…/ }))

  // Assert
  expect(await within(options).findByRole('alert')).toHaveTextContent(
    'Could not open Settings. Your writing is saved. Please try again.',
  )
})

// Value: protects=the first try of somebody who presses Return after a line by habit; fails_when=Command+Enter on the empty row answers that there is no line; no_claim=an empty note, see the test above about a key that did nothing.
test('Command+Enter on the empty row below a line finishes that line', async () => {
  // Arrange
  const { user, note } = await openEditor()

  // Act
  await user.keyboard('Pay the rent{Enter}{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent\n'))
})

// Value: protects=the day that a line belongs to; fails_when=an Undo that was a mistake moves a line of an earlier day to today; no_claim=what CoreLive Dashboard does with it.
test('"Finish again" after Undo in Details gives a line back its old time', async () => {
  // Arrange
  const { user, host, note, command } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  const finish = command.mock.calls.find(([, { type }]) => type === 'complete')
  const completedAt =
    finish?.[1].type === 'complete' ? finish[1].completedAt : undefined
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  await within(details).findByText('Open again in General')
  expect(note).toHaveValue('Pay the rent')

  // Act
  await finishAgain(user)

  // Assert
  expect(
    await within(details).findByRole('button', { name: 'Undo' }),
  ).toBeVisible()
  expect(within(details).queryByText(/^Open again/)).toBeNull()
  expect(note).toHaveValue('- [x] Pay the rent')
  const { completions } = await host.undoHistory(0, 0, 20, '')
  expect(completions.map((line) => line.completedAt)).toEqual([completedAt])
})

// Value: protects=the newest time and category of a line; fails_when="Finish again" comes back with the old ones after somebody else changed the new record and opened it; no_claim=an agent itself.
test('a row that was finished again goes away when somebody else opens its line', async () => {
  // Arrange
  const { user, host, note } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  await finishAgain(user)
  await within(details).findByRole('button', { name: 'Undo' })
  const { completions } = await host.undoHistory(0, 0, 20, '')
  const completionId = completions[0]?.id ?? ''

  // Act
  for (const change of [
    { type: 'correctTime', completedAt: Date.UTC(2026, 0, 2) } as const,
    { type: 'undo' } as const,
  ])
    await act(async () =>
      host.command(0, {
        ...change,
        commandId: crypto.randomUUID(),
        completionId,
      }),
    )

  // Assert
  await waitFor(() =>
    expect(within(details).queryByText('Pay the rent')).toBeNull(),
  )
  expect(screen.queryByRole('button', { name: 'Finish again' })).toBeNull()
  expect(note).toHaveValue('Pay the rent')
})

// Value: protects=the old time of the last line of a year; fails_when=the year says that it is empty, and the row goes with its way back; no_claim=the counts.
test('in Your year, the only line keeps its row after Undo and can be finished again', async () => {
  // Arrange
  const { user, host, note } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  const before = (await host.undoHistory(0, 0, 20, '')).completions[0]
  await user.click(screen.getAllByRole('button', { name: 'Your year' })[0]!)

  // Act
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await screen.findByText('0 finished lines')
  await finishAgain(user)

  // Assert
  await waitFor(() => expect(screen.queryByText('0 finished lines')).toBeNull())
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeVisible()
  const after = (await host.undoHistory(0, 0, 20, '')).completions
  expect(after.map(({ completedAt }) => completedAt)).toEqual([
    before?.completedAt,
  ])
})

// Value: protects=the line that Undo opens; fails_when=an agent takes the line out that was finished last, and Undo below the note opens that one in place of the line with the caret; no_claim="Clear finished lines", where the line leaves by itself.
test('after an agent took out the line that was finished last, Undo means the line with the caret', async () => {
  // Arrange
  const { user, host, note, line, endUndoTime } = await openEditor({
    notes: { 1: 'Tea\nTea' },
  })
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('Tea\n- [x] Tea'))
  act(() => note.setSelectionRange(0, 0))
  fireEvent.select(note)
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Tea\n- [x] Tea'))
  const { completions } = await host.undoHistory(0, 0, 20, '')
  endUndoTime()

  // Act
  await act(async () =>
    host.command(0, {
      type: 'clear',
      commandId: crypto.randomUUID(),
      completionId: completions[0]?.id ?? '',
    }),
  )
  await waitFor(() => expect(note).toHaveValue('- [x] Tea'))
  await user.click(await within(line()).findByRole('button', { name: /^Undo/ }))

  // Assert
  await waitFor(() => expect(note).toHaveValue('Tea'))
})

// Value: protects=knowing why there are two lines after Undo; fails_when=nothing says that the note no longer had the line, or it is said of a line that opened in its place; no_claim=which line Undo takes, which finished-lines.test.ts has.
test('Undo in Details says when it had to write the finished words in a new line', async () => {
  // Arrange: one line as it was finished, and one that somebody wrote over.
  const { user, note } = await openEditor({ notes: { 1: 'Tea\nRead' } })
  act(() => note.setSelectionRange(0, 8))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Tea\n- [x] Read'))
  act(() => note.setSelectionRange(6, 9))
  await user.keyboard('Coffee')
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  const undo = (words: string): HTMLElement =>
    within(details).getByRole('button', { name: 'Undo', description: words })
  await waitFor(() => expect(undo('Tea')).toBeEnabled())

  // Act
  await user.click(undo('Tea'))

  // Assert
  expect(
    await within(details).findByText(
      'Open again in General, in a new line. The note no longer had it as you finished it.',
    ),
  ).toBeVisible()
  expect(note).toHaveValue('Tea\n- [x] Coffee\n- [x] Read')

  // Act
  await waitFor(() => expect(undo('Read')).toBeEnabled())
  await user.click(undo('Read'))

  // Assert
  expect(
    await within(details).findByText('Open again in General'),
  ).toBeVisible()
  expect(note).toHaveValue('Tea\n- [x] Coffee\nRead')
})

// Value: protects=the same for a line of another category; fails_when=only lines of the open note can be finished again; no_claim=none beyond protects.
test('"Finish again" also works for a line of a category that is not open', async () => {
  // Arrange
  const { user, host, note } = await openEditor({ notes: { 2: 'Read' } })
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /Category 2/ }))
  await waitFor(() => expect(note).toHaveValue('Read'))
  act(() => note.focus())
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Read'))
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /General/ }))
  await waitFor(() => expect(note).toHaveValue(''))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  await within(details).findByText('Open again in Category 2')

  // Act
  await finishAgain(user)

  // Assert
  expect(
    await within(details).findByRole('button', { name: 'Undo' }),
  ).toBeVisible()
  expect(within(details).queryByText(/^Open again/)).toBeNull()
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(1)
})

// Value: protects=finishing by pointer while the session is over; fails_when="Sign in" stands in the place of the button; no_claim=the login window.
test('with an ended session, an open line still has its button, and Details leads to the login', async () => {
  // Arrange
  const { user, line } = await openEditor({
    sync: {
      state: 'sign-in-to-sync',
      waitingCount: 0,
      lastSyncedAt: null,
      boundEmail: 'owner@example.com',
    },
  })
  expect(within(line()).getByRole('button', { name: 'Sign in' })).toBeVisible()

  // Act
  await user.keyboard('Pay the rent')

  // Assert
  expect(
    within(line()).getByRole('button', { name: /^Finish the line/ }),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Your session ended. Open details' }),
  ).toBeVisible()
})

// Value: protects=getting the window back; fails_when=somebody closes it and was never told how; no_claim=that the key works, see ShortcutManager.
test('the close button names the key that brings the window back', async () => {
  // Arrange / Act
  await openEditor()

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Close LiveEditor' }),
    ).toHaveAttribute('title', 'Close LiveEditor. ⌥ space brings it back.'),
  )
})

// Value: protects=knowing where writing went; fails_when=a deleted category goes away without a word; no_claim=the move itself, which the storage worker covers.
test('after a category is deleted, the menu says where its writing is', async () => {
  // Arrange
  const { user } = await openEditor({ notes: { 2: 'Read' } })
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(
    await screen.findByRole('option', { name: /Manage categories/ }),
  )
  await user.click(await screen.findByRole('button', { name: 'Category 2' }))
  await user.selectOptions(
    screen.getByRole('combobox', { name: /Move/ }),
    'General',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Delete category' }))

  // Assert
  expect(
    await screen.findByText(
      '“Category 2” was deleted. Its writing is in General.',
    ),
  ).toBeVisible()
})

// Value: protects=Command+Z also after a pause; fails_when=it only works while the Undo button is shown, and then goes to the browser; no_claim=how long the button is shown.
test('Command+Z takes a finish back after the Undo button is gone', async () => {
  // Arrange
  const { user, note, endUndoTime } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  endUndoTime()

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Pay the rent'))
})

// Value: protects=the finish before the one that the button took back; fails_when=Command+Z looks for the line that is open again already; no_claim=none beyond protects.
test('after the Undo button, Command+Z takes back the finish before it', async () => {
  // Arrange
  const { user, note, line } = await openEditor({ notes: { 1: 'A\nB' } })
  for (const [place, text] of [
    [1, '- [x] A\nB'],
    [9, '- [x] A\n- [x] B'],
  ] as const) {
    act(() => note.setSelectionRange(place, place))
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    await waitFor(() => expect(note).toHaveValue(text))
  }
  await user.click(await within(line()).findByRole('button', { name: /^Undo/ }))
  await waitFor(() => expect(note).toHaveValue('- [x] A\nB'))

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('A\nB'))
})

// Value: protects=changing one's mind twice when finished lines clear away; fails_when=Shift+Command+Z cannot find the line, because it came back as a new row; no_claim=the clearing itself.
test('Shift+Command+Z finishes a line again that had cleared away', async () => {
  // Arrange
  const { user, note, command } = await openEditor({
    settings: { liveEditorClearOnComplete: true, liveEditorClearDelayMs: 0 },
  })
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue(''))
  await user.keyboard('{Meta>}z{/Meta}')
  await waitFor(() => expect(note).toHaveValue('Pay the rent'))

  // Act
  await user.keyboard('{Meta>}{Shift>}Z{/Shift}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue(''))
  const times = command.mock.calls.flatMap(([, input]) =>
    input.type === 'complete' ? [input.completedAt] : [],
  )
  expect(times).toEqual([times[0], times[0]])
})

// Value: protects=an answer for a key that does nothing; fails_when=an empty row counts as an open line; no_claim=none beyond protects.
test('Command+Enter on a selection of empty rows says that no line is open', async () => {
  // Arrange
  const { user, note, line } = await openEditor({
    notes: { 1: '- [x] A\n\n\nB' },
  })
  act(() => note.setSelectionRange(7, 9))

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(
    await within(line()).findByText('There is no open line in the selection.'),
  ).toBeVisible()
  expect(note).toHaveValue('- [x] A\n\n\nB')
})

// Value: protects=text that nobody typed; fails_when=Command+Z or Shift+Command+Z writes words from before a finish into the note; no_claim=that Chromium keeps such steps, which was seen in it.
test('the browser may not undo or redo steps from before a finish', async () => {
  // Arrange
  const { user, note } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  /** Asks like Chromium does before a step, and answers whether it may go on. */
  const mayStep = (inputType: string): boolean =>
    note.dispatchEvent(
      new InputEvent('beforeinput', { inputType, cancelable: true }),
    )

  // Act / Assert
  expect([mayStep('historyUndo'), mayStep('historyRedo')]).toEqual([
    false,
    false,
  ])

  // Act: letters since then can be taken back.
  await user.keyboard('{End}{Enter}B')

  // Assert
  expect([mayStep('historyUndo'), mayStep('historyRedo')]).toEqual([
    true,
    false,
  ])
})

// Value: protects=the category that somebody gave a line; fails_when="Finish again" puts it back into the category of the note with its text; no_claim=none beyond protects.
test('"Finish again" keeps the category that a finished line was moved to', async () => {
  // Arrange
  const { user, host, note } = await openEditor({ notes: { 2: '' } })
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(
    await within(details).findByRole('button', { name: 'Change category' }),
  )
  await user.click(await screen.findByRole('option', { name: 'Category 2' }))
  await within(details).findByText('Category 2')
  await user.click(
    await within(details).findByRole('button', {
      name: 'Undo',
      description: 'Pay the rent',
    }),
  )

  // Act
  await finishAgain(user)

  // Assert
  await within(details).findByRole(
    'button',
    { name: 'Undo' },
    { timeout: 5000 },
  )
  expect(await within(details).findByText('Category 2')).toBeVisible()
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(1)
})

// Value: protects=an offer that is true; fails_when="Finish the line" stands beside a caret where the key does nothing; no_claim=none beyond protects.
test('"Finish the line" is only offered where the caret is at an open line', async () => {
  // Arrange
  const { note, line } = await openEditor({
    notes: { 1: '- [x] Buy milk\nPay the rent' },
  })
  const offer = (): HTMLElement | null =>
    within(line()).queryByRole('button', { name: /^Finish the line/ })
  moveCaret(note, note.value.length)
  expect(offer()).toBeVisible()

  // Act
  moveCaret(note, 14)

  // Assert
  expect(offer()).toBeNull()
})

// Value: protects=taking back what was done in one go; fails_when=Undo after a selection opens only its last line; no_claim=what Command+Z does, which goes one by one.
test('several lines that were finished together are counted, and Undo opens all of them', async () => {
  // Arrange
  const { user, note, line } = await openEditor({ notes: { 1: 'A\nB\nC' } })
  act(() => note.setSelectionRange(0, 5))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await within(line()).findByText('3 lines finished.')

  // Act
  await user.click(within(line()).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await within(line()).findByText('3 lines are open again.'),
  ).toBeVisible()
  expect(note).toHaveValue('A\nB\nC')
  expect(note).toHaveFocus()
})

// Value: protects=typing on after a failed save; fails_when=Retry leaves the focus on the page and the next letters go nowhere; no_claim=what makes a disk fail.
test('after Retry the caret is in the note again', async () => {
  // Arrange
  const { user, line, note, command } = await openEditor()
  command.mockResolvedValueOnce({ ok: false, reason: 'storage-failed' })
  await user.keyboard('Pay the rent')
  const retry = await within(line()).findByRole('button', { name: 'Retry' })

  // Act
  await user.click(retry)

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent('Saved on this Mac'))
  expect(note).toHaveFocus()
})

// Value: protects=finished lines that Undo does not mean; fails_when=Undo for several lines counts back from the newest finish of another note; no_claim=none beyond protects.
test('Undo for several lines opens exactly those, also after a look at another note', async () => {
  // Arrange: two lines finished together here, and then two in another category.
  const { user, note, line, host } = await openEditor({
    notes: { 1: 'A\nB', 2: 'C\nD' },
  })
  act(() => note.setSelectionRange(0, 3))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await within(line()).findByText('2 lines finished.')
  const undo = within(line()).getByRole('button', { name: 'Undo' })
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /Category 2/ }))
  await waitFor(() => expect(note).toHaveValue('C\nD'))

  // Act
  await user.click(undo)

  // Assert
  await within(line()).findByText('2 lines are open again.')
  expect(note).toHaveValue('C\nD')
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(0)
})

// Value: protects=a count that is true; fails_when=a line that was refused is counted as finished; no_claim=why main refuses.
test('of several lines, only those that were saved are counted', async () => {
  // Arrange
  const { user, note, line, command } = await openEditor({
    notes: { 1: 'A\nB\nC' },
  })
  const send = command.getMockImplementation()!
  let completions = 0
  command.mockImplementation(async (generation, input) => {
    if (input.type === 'complete' && ++completions === 2)
      return { ok: false, reason: 'invalid-row' }
    return send(generation, input)
  })
  act(() => note.setSelectionRange(0, 5))

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(await within(line()).findByText('2 lines finished.')).toBeVisible()
  expect(note).toHaveValue('- [x] A\nB\n- [x] C')
})

// Value: protects=the writing of one note from another; fails_when=Command+Z in a note with the same text may still undo steps of the note before; no_claim=what the browser would write.
test('another note starts without the undo steps of the one before, also with the same text', async () => {
  // Arrange: a text typed and deleted, so both notes are empty.
  const { user, note } = await openEditor({ notes: { 2: '' } })
  await user.keyboard('private{Backspace>7/}')
  expect(note).toHaveValue('')
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /Category 2/ }))
  await waitFor(() =>
    expect(
      screen.getByRole('combobox', { name: /Writing category/ }),
    ).toHaveTextContent('Category 2'),
  )

  // Act
  const mayUndo = note.dispatchEvent(
    new InputEvent('beforeinput', {
      inputType: 'historyUndo',
      cancelable: true,
    }),
  )

  // Assert
  expect(mayUndo).toBe(false)
})

// Value: protects=the line that was meant; fails_when=Shift+Command+Z finishes another line with the same words; no_claim=none beyond protects.
test('Shift+Command+Z finishes the same line again and not its twin', async () => {
  // Arrange
  const { user, note } = await openEditor({ notes: { 1: 'Ship\n- [ ] Ship' } })
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('Ship\n- [x] Ship'))
  await user.keyboard('{Meta>}z{/Meta}')
  await waitFor(() => expect(note).toHaveValue('Ship\n- [ ] Ship'))

  // Act
  await user.keyboard('{Meta>}{Shift>}Z{/Shift}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Ship\n- [x] Ship'))
})

/** Waits until the storage worker has the note as it stands in the field.
 * @example await untilSaved(note, command)
 */
async function untilSaved(
  note: HTMLTextAreaElement,
  command: Mock<OfflineEditorAPI['command']>,
): Promise<void> {
  await waitFor(() => {
    const saves = command.mock.calls.flatMap(([, input]) =>
      input.type === 'save' ? [input.rows.map(({ text }) => text)] : [],
    )
    expect(saves.at(-1)?.join('\n')).toBe(note.value)
  })
}

// Value: protects=one line for one finished thing; fails_when=a finished line that was cut in two and joined again has no record, and Undo adds its words a second time; no_claim=that it gets its record back.
test('Undo in Details writes no second copy of a line that was split and joined again', async () => {
  // Arrange
  const { user, host, note, command } = await openEditor({
    notes: { 1: 'Tea' },
  })
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Tea'))
  act(() => note.setSelectionRange(7, 7))
  await user.keyboard('{Enter}')
  expect(note).toHaveValue('- [x] T\nea')
  await untilSaved(note, command)
  await user.keyboard('{Backspace}')
  await untilSaved(note, command)

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByTitle(
      'That change could not be applied. Your writing is still saved.',
    ),
  ).toBeVisible()
  expect(note).toHaveValue('- [x] Tea')
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(1)
})

// Value: protects=one line for one finished thing; fails_when=a line is cut out, the finished line below it loses its record with it, and Undo adds the words of that one a second time; no_claim=that the line below keeps its record.
test('Undo in Details writes no second copy of the finished line below one that was cut out', async () => {
  // Arrange
  const { user, host, note, command } = await openEditor({
    notes: { 1: 'Tea\nBread\nRead' },
  })
  act(() => note.setSelectionRange(0, 9))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Tea\n- [x] Bread\nRead'))
  act(() => note.setSelectionRange(0, 10))
  await user.cut()
  await untilSaved(note, command)
  act(() => note.setSelectionRange(12, 12))
  await user.paste()
  expect(note).toHaveValue('- [x] Bread\n- [x] Tea\nRead')
  await untilSaved(note, command)

  // Act: Bread was finished last, so it is the first one in the list.
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  const [undoBread] = await within(details).findAllByRole('button', {
    name: 'Undo',
  })
  await user.click(undoBread!)

  // Assert
  expect(
    await screen.findByTitle(
      'That change could not be applied. Your writing is still saved.',
    ),
  ).toBeVisible()
  expect(note).toHaveValue('- [x] Bread\n- [x] Tea\nRead')
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(2)
})

/** Gives the document the insert of Chromium, which the test DOM lacks: it keeps to the length of the note and tells the field.
 * @example letAppInsert()
 */
function letAppInsert(): void {
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (_name: string, _hasUi: boolean, text: string): void => {
      const field = document.activeElement
      if (!(field instanceof HTMLTextAreaElement)) return
      const { selectionStart, selectionEnd, maxLength, value } = field
      const room = maxLength < 0 ? text.length : maxLength - value.length
      const data = text.slice(0, Math.max(0, room))
      if (data === '') return
      // React overrides the setter of the element, and a change through it would be none for React.
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(
        field,
        value.slice(0, selectionStart) + data + value.slice(selectionEnd),
      )
      const caret = selectionStart + data.length
      field.setSelectionRange(caret, caret)
      field.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data,
        }),
      )
    },
  })
  cleanups.push(async () => {
    Reflect.deleteProperty(document, 'execCommand')
  })
}

/** Types letters as Chromium reports them: just before each one it asks with a `textInput` event.
 * @example await typeAtOnce(note, 'Call the dentist')
 */
function typeAtOnce(note: HTMLTextAreaElement, text: string): void {
  for (const data of text)
    act(() => {
      const event = Object.assign(
        new Event('textInput', { bubbles: true, cancelable: true }),
        { data },
      )
      if (note.dispatchEvent(event))
        document.execCommand('insertText', false, data)
    })
}

// Value: protects=every letter that somebody writes; fails_when=the letters after Command+Enter go away with a finish that is refused; no_claim=why main refuses it.
test('words that follow Command+Enter stay on the next line when the finish is refused', async () => {
  // Arrange
  letAppInsert()
  const { user, host, note, command } = await openEditor({
    notes: { 1: 'Water the plants' },
  })
  const answer = command.getMockImplementation()!
  command.mockImplementation(async (generation, input) => {
    if (input.type !== 'complete') return answer(generation, input)
    await new Promise((resolve) => setTimeout(resolve, 50))
    return { ok: false, reason: 'revision-conflict' }
  })

  // Act
  await user.keyboard('{Meta>}{Enter}')
  typeAtOnce(note, 'Call the dentist')

  // Assert
  await untilSaved(note, command)
  expect(note).toHaveValue('Water the plants\nCall the dentist')
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(0)
})

/** Opens a note with one line, and lets the answer to Command+Enter come after the next letter or paste, however slow the Mac is.
 * @example const { note, command } = await openWithLateFinish('Tea')
 */
async function openWithLateFinish(
  text: string,
  settings: Partial<UserSettingsState> = {},
) {
  letAppInsert()
  const editor = await openEditor({ notes: { 1: text }, settings })
  // All letters of one test are typed in one go, so a timer ends after the last one.
  const typed = new Promise<void>((resolve) => {
    for (const type of ['textInput', 'paste'])
      editor.note.addEventListener(type, () => setTimeout(resolve), {
        once: true,
      })
  })
  const answer = editor.command.getMockImplementation()!
  editor.command.mockImplementation(async (generation, input) => {
    const result = await answer(generation, input)
    if (input.type === 'complete') await typed
    return result
  })
  return editor
}

// Value: protects=a space that somebody types; fails_when=it is taken for the new line although the finish can still be refused; no_claim=a space after the answer, where the new line stands for it.
test('a space that follows Command+Enter at once stays, behind the new line', async () => {
  // Arrange
  const { user, note, command } = await openWithLateFinish('Tea')

  // Act
  await user.keyboard('{Meta>}{Enter}')
  typeAtOnce(note, ' X')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Tea\n X'))
  await untilSaved(note, command)
})

// Value: protects=the rows that somebody pastes; fails_when=a text with a line break of its own gets another one before it; no_claim=a paste after the answer.
test('a text that begins with a line break gets no second one when it follows Command+Enter at once', async () => {
  // Arrange
  const { user, note, command } = await openWithLateFinish('Tea')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  act(() => {
    fireEvent.paste(note, { clipboardData: { getData: () => '\nCoffee' } })
    document.execCommand('insertText', false, '\nCoffee')
  })

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Tea\nCoffee'))
  await untilSaved(note, command)
})

// Value: protects=the next thing below a line that has its mark already; fails_when=the room for a mark that is still to come is asked of it too, and in a long note the letters join the line; no_claim=a line without a mark, see finished-lines.test.ts.
test('in a long note, words that follow Command+Enter on a line with a mark stand on the next line', async () => {
  // Arrange: a pasted mark has no record yet, and the line clears away when it is finished.
  const above = 'p'.repeat(50_926)
  const { user, note, command } = await openWithLateFinish(
    `${above}\n- [x] Tea`,
    { liveEditorClearOnComplete: true, liveEditorClearDelayMs: 0 },
  )

  // Act
  await user.keyboard('{Meta>}{Enter}')
  typeAtOnce(note, 'X')

  // Assert
  await waitFor(() => expect(note.value.slice(50_926)).toBe('\nX'))
  await untilSaved(note, command)
})

// Value: protects=the same words as before in every other place; fails_when=a letter in the middle of the line that is being finished starts a new line; no_claim=none beyond protects.
test('a letter in the middle of the line that is being finished stays there', async () => {
  // Arrange
  const { user, note, command } = await openWithLateFinish('Water the plants')
  act(() => note.setSelectionRange(5, 5))

  // Act
  await user.keyboard('{Meta>}{Enter}')
  typeAtOnce(note, 's')

  // Assert
  expect(note).toHaveValue('Waters the plants')
  await untilSaved(note, command)
})

// Value: protects=knowing where a line is; fails_when="Finish again" says that all is as before although the category was refused; no_claim=why main refuses.
test('"Finish again" says when the category of the line could not be set', async () => {
  // Arrange
  const { user, note, command } = await openEditor({ notes: { 2: '' } })
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(
    await within(details).findByRole('button', { name: 'Change category' }),
  )
  await user.click(await screen.findByRole('option', { name: 'Category 2' }))
  await within(details).findByText('Category 2')
  await user.click(
    await within(details).findByRole('button', {
      name: 'Undo',
      description: 'Pay the rent',
    }),
  )
  const send = command.getMockImplementation()!
  command.mockImplementation(async (generation, input) =>
    input.type === 'moveCompletion'
      ? { ok: false, reason: 'category-unavailable' }
      : send(generation, input),
  )

  // Act
  await finishAgain(user)

  // Assert
  expect(
    await screen.findByText(
      'Finished again, with its old time. Its category could not be changed.',
    ),
  ).toBeVisible()
})

// Value: protects=an offer that is there when the key works; fails_when=a selection inside a line hides the button; no_claim=none beyond protects.
test('"Finish the line" is offered for a selection of only the space in a line', async () => {
  // Arrange
  const { note, line } = await openEditor({ notes: { 1: 'Buy milk' } })

  // Act
  act(() => {
    note.setSelectionRange(3, 4)
    document.dispatchEvent(new Event('selectionchange'))
  })

  // Assert
  expect(
    within(line()).getByRole('button', { name: /^Finish the line/ }),
  ).toBeVisible()
})

// Value: protects=finished lines from the next letters; fails_when=they stay selected, so typing replaces them; no_claim=the replacing itself, which the browser does and which was seen on video.
test('after several lines were finished together, the caret stands behind them and nothing is selected', async () => {
  // Arrange
  const { user, note, line } = await openEditor({ notes: { 1: 'A\nBread\nC' } })
  act(() => note.setSelectionRange(0, 4))

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await within(line()).findByText('2 lines finished.')

  // Assert: at the end of the second line, also when the selection ended inside it.
  expect(note).toHaveValue('- [x] A\n- [x] Bread\nC')
  expect([note.selectionStart, note.selectionEnd]).toEqual([19, 19])
})

// Value: protects=answers that belong to the note; fails_when="Write a line first." stands above the lists of Details or Your year; no_claim=how long it stands below the note.
test.each(['Details', 'Your year'])(
  'the answer to an empty Command+Enter stays with the note when "%s" opens',
  async (view) => {
    // Arrange
    const { user, line } = await openEditor()
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    await waitFor(() => expect(line()).toHaveTextContent('Write a line first.'))

    // Act
    await user.click(screen.getByRole('button', { name: view }))

    // Assert
    expect(await screen.findByRole('region', { name: view })).toBeVisible()
    expect(screen.queryByText('Write a line first.')).toBeNull()
  },
)

// Value: protects=the time of a finished line; fails_when=a click on its check mark asks for something, so that Shift+Command+Z before the answer gives the time to an equal line below; no_claim=the same with Command+Z instead of the click, which is as in 0.35.0.
test('a click on a check mark and Shift+Command+Z before any answer change nothing', async () => {
  // Arrange
  const { user, note, command, host } = await openEditor({
    notes: { 1: 'Run\nRun' },
  })
  act(() => note.setSelectionRange(3, 3))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Run\nRun'))
  const before = await host.undoHistory(0, 0, 20, '')
  const answer = command.getMockImplementation()!
  const held: (() => void)[] = []
  command.mockImplementation(async (generation, input) => {
    if (input.type === 'undo')
      await new Promise<void>((resolve) => {
        held.push(resolve)
      })
    return answer(generation, input)
  })

  // Act
  await user.click(document.querySelector('[data-finished-check] svg')!)
  fireEvent.keyDown(note, { key: 'z', metaKey: true, shiftKey: true })
  for (const release of held) release()
  await act(async () => new Promise((done) => setTimeout(done, 400)))

  // Assert
  expect(note).toHaveValue('- [x] Run\nRun')
  expect(await host.undoHistory(0, 0, 20, '')).toEqual(before)
})

// Value: protects=the lines of a writer who presses Command+Z out of habit; fails_when=the key does something in Details that nobody sees in the note; no_claim=the button beside the result.
test('Command+Z in Details finishes nothing and moves nothing', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  await within(details).findByText('Open again in General')
  const before = await host.snapshot()

  // Act
  await user.keyboard('{Meta>}z{/Meta}{Meta>}{Shift>}z{/Shift}{/Meta}')
  await act(async () => new Promise((done) => setTimeout(done, 100)))

  // Assert
  expect(await host.snapshot()).toEqual(before)
  expect(await finishedWords(host)).toEqual([])
})

// Value: protects=the key of View ▸ Details; fails_when=it does nothing or cannot go back; no_claim=the menu item itself.
test('View ▸ Details opens Details, and its key goes back to the note', async () => {
  // Arrange
  const { note, openDetails } = await openEditor()

  // Act
  act(() => openDetails(true))

  // Assert
  expect(await screen.findByRole('region', { name: 'Details' })).toBeVisible()

  // Act
  act(() => openDetails(true))

  // Assert
  expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
  expect(note).toHaveFocus()
})

// Value: protects=words that are selected in the note that somebody leaves, and the letters for the other one; fails_when=a letter that comes before main has answered replaces them or goes nowhere, or the late answer closes Details again; no_claim=none beyond protects.
test.each([
  ['a letter', 'none'],
  ['two presses of the key of View ▸ Details and a letter', 'menu'],
  ['Escape and a letter', 'escape'],
])(
  'after "Open note", %s change nothing in the old note, and the letter is in the other one',
  async (_name, way) => {
    // Arrange: a line of another category is open again, and the words of this note are selected.
    const { user, note, command, line, openDetails } = await openEditor({
      notes: { 1: 'Keep!', 2: 'Tea' },
    })
    const picker = (): HTMLElement =>
      screen.getByRole('combobox', { name: /Writing category/ })
    await user.click(picker())
    await user.click(await screen.findByRole('option', { name: /Category 2/ }))
    await waitFor(() => expect(note).toHaveValue('Tea'))
    act(() => note.focus())
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    await waitFor(() => expect(note).toHaveValue('- [x] Tea'))
    await user.click(picker())
    await user.click(await screen.findByRole('option', { name: /General/ }))
    await waitFor(() => expect(note).toHaveValue('Keep!'))
    act(() => note.setSelectionRange(0, 5))
    await user.click(screen.getByRole('button', { name: 'Details' }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    const open = await screen.findByRole('button', { name: 'Open note' })
    await waitFor(() => expect(open).toBeEnabled())
    const answer = command.getMockImplementation()!
    let release = (): void => undefined
    command.mockImplementation(async (generation, input) => {
      if (input.type === 'select')
        await new Promise<void>((resolve) => {
          release = resolve
        })
      return answer(generation, input)
    })
    await user.click(open)

    // Act
    if (way === 'menu') {
      act(() => openDetails(true))
      expect(screen.getByRole('region', { name: 'Details' })).toBeVisible()
      act(() => openDetails(true))
    }
    if (way === 'escape') await user.keyboard('{Escape}')
    await user.keyboard('X')

    // Assert
    expect(note).toHaveValue('TeaX')

    // Act
    command.mockImplementation(answer)
    release()

    // Assert
    await waitFor(() => expect(line()).toHaveTextContent('Saved on this Mac'))
    expect(note).toHaveValue('TeaX')
    await user.click(picker())
    await user.click(await screen.findByRole('option', { name: /General/ }))
    await waitFor(() => expect(note).toHaveValue('Keep!'))
  },
)

// Value: protects=letters for the note that stays open; fails_when=the way back from Details waits, although the chosen category is the open one; no_claim=another category, see the test above.
test('after the open category is chosen again, "Back to note" leads to the note at once', async () => {
  // Arrange
  const { user, note, command, line } = await openEditor({
    notes: { 1: 'Tea' },
  })
  const answer = command.getMockImplementation()!
  let release = (): void => undefined
  command.mockImplementation(async (generation, input) => {
    if (input.type === 'select')
      await new Promise<void>((resolve) => {
        release = resolve
      })
    return answer(generation, input)
  })
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /General/ }))
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Back to note' }))

  // Assert
  expect(note).toHaveFocus()

  // Act
  await user.keyboard('X')
  command.mockImplementation(answer)
  release()

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent('Saved on this Mac'), {
    timeout: 3000,
  })
  expect(note).toHaveValue('TeaX')
})

// Value: protects=the lines below the pressed one; fails_when=a row goes away after Undo, so that the second half of a double click opens the next line, or finishes this one again; no_claim=the time of a double click in System Settings.
test('a double click on Undo in Details opens one line, and every row stays where it is', async () => {
  // Arrange
  const { user, note, host } = await openEditor({ notes: { 1: 'One\nTwo' } })
  note.setSelectionRange(0, 7)
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  const [first] = await within(details).findAllByRole('button', {
    name: 'Undo',
  })
  await waitFor(() => expect(first).toBeEnabled())

  // Act: the second press comes after the answer, when the button has another meaning.
  fireEvent.click(first!, { detail: 1 })
  await within(details).findByText('Open again in General')
  await waitFor(() => expect(first).toBeEnabled())
  expect(first).toHaveTextContent('Finish again')
  fireEvent.click(first!, { detail: 2 })
  await act(async () => new Promise((done) => setTimeout(done, 100)))

  // Assert
  expect(note).toHaveValue('- [x] One\nTwo')
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(1)
  expect(
    within(details)
      .getAllByRole('listitem')
      .map(({ textContent }) => textContent),
  ).toEqual([
    expect.stringMatching(/^TwoOpen again in GeneralFinish again/),
    expect.stringMatching(/^One\d\d:\d\d · GeneralUndo/),
  ])

  // Act
  fireEvent.click(first!, { detail: 1 })

  // Assert: the same button, in the same row.
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
  await waitFor(() => expect(first).toHaveTextContent('Undo'))
  expect(first).toBeInTheDocument()
})

// Value: protects=knowing what the lists show; fails_when=the menu of categories stands over Details and Your year like a filter that does not filter; no_claim=the note, where it chooses.
test('Details and Your year have the way back to the note where the note has its category', async () => {
  // Arrange
  const { user } = await openEditor()

  for (const view of ['Details', 'Your year']) {
    // Act
    await user.click(screen.getByRole('button', { name: view }))

    // Assert
    const back = await screen.findByRole('button', { name: 'Back to note' })
    expect(
      screen.queryByRole('combobox', { name: /^Writing category/ }),
    ).toBeNull()

    // Act
    await user.click(back)

    // Assert
    expect(
      screen.getByRole('combobox', { name: /^Writing category/ }),
    ).toBeVisible()
  }
})

test('"Write a line" in empty Details leads to the note', async () => {
  // Arrange
  const { user, note } = await openEditor()
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Write a line' }))

  // Assert
  await waitFor(() => expect(note).toHaveFocus())
  expect(note).toBeVisible()
})

test('after an export, "Show in Finder" beside the result shows the file', async () => {
  // Arrange
  const { user, host } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await user.click(screen.getByRole('button', { name: 'Details' }))
  await screen.findByRole('button', { name: 'Undo' })
  await user.click(screen.getByRole('button', { name: 'Export writing' }))

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Show in Finder' }),
  )

  // Assert
  expect(screen.getByText('Writing exported.')).toBeVisible()
  expect(host.showFiles).toHaveBeenCalledExactlyOnceWith('export')
})

// Value: protects=finding an old line; fails_when=the search is only there after Command+F or above many lines, or the key does not lead to it; no_claim=what it finds.
test('the search stands above the lines in Details, and Command+F leads to it', async () => {
  // Arrange
  const { user } = await openEditor({ notes: { 1: 'Water the plants' } })
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  const search = await screen.findByRole('searchbox', {
    name: 'Search finished lines',
  })
  expect(search).toBeVisible()
  expect(search).not.toHaveFocus()

  // Act
  await user.keyboard('{Meta>}f{/Meta}')

  // Assert
  await waitFor(() => expect(search).toHaveFocus())

  // Act
  await user.click(screen.getByRole('button', { name: 'Back to note' }))
  await user.keyboard('{Meta>}f{/Meta}')

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('searchbox', { name: 'Search finished lines' }),
    ).toHaveFocus(),
  )
})
