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
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import type { UserSettingsState } from '@corelive/desktop-contract/settings'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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

beforeEach(() => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Macintosh')
})
afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  for (const each of cleanups.splice(0)) await each()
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
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 0,
    sync,
    workspace: await worker.call('open', null),
  }
  const listeners = new Set<(next: OfflineEditorSnapshot) => void>()
  const openDetails = new Set<(canClose: boolean) => void>()
  const steps = new Set<(step: 'undo' | 'redo') => void>()
  const command = vi.fn<OfflineEditorAPI['command']>(
    async (generation, input) => {
      try {
        const { writtenDraft, ...workspace } = await worker.call(
          'command',
          input,
        )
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
  for (const number of notesOnlyCategories ?? [])
    await command(0, {
      type: 'categorySetNotesOnly',
      commandId: crypto.randomUUID(),
      categoryId: snapshot.workspace.categories[number - 1]?.id ?? '',
      notesOnly: true,
    })
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () => snapshot,
    command,
    draft: async (_generation, categoryId) =>
      worker.call('draft', { categoryId }),
    retry: async () => undefined,
    details: async (_generation, offset, limit) =>
      worker.call('details', { offset, limit }),
    undoHistory: async (_generation, offset, limit, search) =>
      worker.call('undoHistory', { offset, limit, search }),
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
    onStep: (listener) => {
      steps.add(listener)
      return () => steps.delete(listener)
    },
    onOpenDetails: (listener) => {
      openDetails.add(listener)
      return () => openDetails.delete(listener)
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
    /** The line below the note, with its button. */
    /** Main says that Edit ▸ Undo or Redo was chosen. */
    chooseStep: (step: 'undo' | 'redo'): void => {
      for (const listener of steps) listener(step)
    },
    /** Main says that View ▸ Details was chosen, with its key in the window in front. */
    openDetails: (canClose: boolean): void => {
      for (const listener of openDetails) listener(canClose)
    },
    line: (): HTMLElement => screen.getByRole('contentinfo'),
  }
}

// Value: protects=a new person learns one key at a time, where it is needed; fails_when=the key is only in the empty note,
// or a hint stays after its key was used; no_claim=the time between the steps.
test('the line below the note teaches the key for the first line, then Undo, then the key of the window', async () => {
  // Arrange
  const { user, line, note } = await openEditor({
    settings: { liveEditorToastDurationMs: 2000 },
  })
  expect(note).toHaveAttribute(
    'placeholder',
    'Write one thing, such as “Call the dentist”.\nWhen it is done, press ⌘ return. It stays with its day.',
  )
  expect(line()).toHaveTextContent(
    /^Your writing stays on this Mac⌥ space shows and hides this window/,
  )

  // Act
  await user.keyboard('Water the plants')

  // Assert
  expect(line()).toHaveTextContent('Finish the line⌘ return')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() =>
    expect(line()).toHaveTextContent(
      'Finished. It stays with today.Type the next one.Undo',
    ),
  )
  expect(note).toHaveValue('- [x] Water the plants')
  await waitFor(
    () => expect(line()).toHaveTextContent('See it in Your year⌘Y'),
    { timeout: 5000 },
  )

  // Act
  await user.keyboard('{End}{Enter}One{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() =>
    expect(note).toHaveValue('- [x] Water the plants\n- [x] One'),
  )
  await waitFor(
    () =>
      expect(line()).toHaveTextContent('⌥ space shows and hides this window'),
    { timeout: 5000 },
  )

  // Act
  await user.keyboard('{End}{Enter}Two{Meta>}{Enter}{/Meta}')
  await waitFor(() =>
    expect(note).toHaveValue('- [x] Water the plants\n- [x] One\n- [x] Two'),
  )
  await user.click(
    await within(line()).findByRole(
      'button',
      { name: /^See it in Your year/ },
      { timeout: 5000 },
    ),
  )
  await user.click(await screen.findByRole('button', { name: 'Back to note' }))

  // Assert: who has seen the year only needs the key of the window.
  expect(line()).toHaveTextContent('⌥ space shows and hides this window')
}, 20_000)

// Value: protects=the key that everybody presses after a mistake; fails_when=Command+Z does nothing after a finish, or
// takes back the finish while the writer meant the letters typed since; no_claim=how letters are put together, see textHistory.test.ts.
test('Command+Z takes back the line that was just finished, and leaves it alone after more typing', async () => {
  // Arrange
  const { user, note, line, command } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await within(line()).findByRole('button', {
    name: 'Undo the last finished line',
  })

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  expect(note).toHaveFocus()
  expect(line()).toHaveTextContent('The line is open again.')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await within(line()).findByRole('button', {
    name: 'Undo the last finished line',
  })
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
  await user.click(
    await within(line()).findByRole('button', {
      name: 'Undo the last finished line',
    }),
  )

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
      name: 'Undo the last finished line',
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
  await within(line()).findByText('Finished. It stays with today.')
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

// Value: protects=a sign that needs no knowledge of Markdown, beside text that stays as it is; fails_when=the text changes, or
// a line has no sign; no_claim=that the characters have no width, which a test in Chromium checks.
test('a finished line has a check mark and "- [ ]" a box, and the text keeps its characters', async () => {
  // Arrange
  const text =
    '- [x] Water the plants\n  - [x] Call the dentist\n- [ ] Buy milk\nIdeas'

  // Act
  const { note } = await openEditor({ notes: { 1: text } })

  // Assert
  expect(
    [...document.querySelectorAll('[data-finished-check]')].map(
      ({ textContent }) => textContent,
    ),
  ).toEqual(['- [x] ', '- [x] '])
  expect(
    screen
      .getAllByRole('button', { name: /^(Open|Finish) the line.*: / })
      .map((sign) => sign.getAttribute('aria-label')),
  ).toEqual([
    'Open the line again: Water the plants',
    'Open the line again: Call the dentist',
    'Finish the line: Buy milk',
  ])
  expect(note).toHaveValue(text)
})

/** The words of the finished lines that this Mac has, the newest first. */
const finishedWords = async (host: OfflineEditorAPI): Promise<string[]> =>
  (await host.undoHistory(0, 0, 20, '')).completions.map(({ title }) => title)

// Value: protects=taking a finish back where everybody tries it first; fails_when=the press does nothing, only the text changes
// and the day keeps the line, or its old time is lost; no_claim=the size of the mark.
test('a press on the check mark opens the line, and Command+Z gives it back with its old time', async () => {
  // Arrange
  const { user, note, host, line } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  const [before] = (await host.undoHistory(0, 0, 20, '')).completions

  // Act
  await user.click(
    screen.getByRole('button', {
      name: 'Open the line again: Water the plants',
    }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  expect(await finishedWords(host)).toEqual([])
  await waitFor(() =>
    expect(line()).toHaveTextContent('The line is open again.'),
  )
  expect(note).toHaveFocus()

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  const [after] = (await host.undoHistory(0, 0, 20, '')).completions
  expect(after?.completedAt).toBe(before?.completedAt)

  // Act
  await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('Water the plants'))
  expect(await finishedWords(host)).toEqual([])
})

// Value: protects=the finish that nobody meant when one check mark of several is pressed; fails_when=Command+Z after a press takes
// back another finish; no_claim=none beyond protects.
test('after a press on one check mark, Command+Z leaves the other finished line alone', async () => {
  // Arrange
  const { user, note } = await openEditor()
  await user.keyboard('One{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One'))
  await user.keyboard('{Enter}Two{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
  await user.click(
    screen.getByRole('button', { name: 'Open the line again: One' }),
  )
  await waitFor(() => expect(note).toHaveValue('One\n- [x] Two'))

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
})

// Value: protects=a way to finish a line of a Markdown list with the pointer; fails_when=the box is only a picture; no_claim=none beyond protects.
test('a press on the box beside "- [ ]" finishes the line', async () => {
  // Arrange
  const { user, note, host } = await openEditor({
    notes: { 1: '- [ ] Buy milk\nIdeas' },
  })

  // Act
  await user.click(screen.getByRole('button', { name: /^Finish the line:/ }))

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Buy milk\nIdeas'))
  expect(await finishedWords(host)).toEqual(['Buy milk'])
})

// Value: protects=opening a line that came from a file or was typed with its mark; fails_when=the press does nothing or shows an
// error, because no record belongs to the line; no_claim=Command+Z of the browser, which a test in Chromium checks.
test('a press on the check mark of a line without a record takes only its mark away', async () => {
  // Arrange
  const deleted = vi.fn(() => {
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: 'Write one thing',
    })
    const { value, selectionStart, selectionEnd } = field
    fireEvent.input(field, {
      target: {
        value: value.slice(0, selectionStart) + value.slice(selectionEnd),
      },
    })
    return true
  })
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: deleted,
  })
  cleanups.push(async () => {
    Reflect.deleteProperty(document, 'execCommand')
  })
  const { user, note, line } = await openEditor({
    notes: { 1: 'Ideas\n- [x] From a file' },
  })

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Open the line again: From a file' }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('Ideas\nFrom a file'))
  expect(deleted).toHaveBeenCalledExactlyOnceWith('delete')
  await waitFor(() =>
    expect(line()).toHaveTextContent('The line is open again.'),
  )
})

// Value: protects=one finished line for one thing that was done; fails_when=a corrected typo leaves the old words in Details,
// or Undo adds a second line; no_claim=what CoreLive Dashboard does with the new words, see WorkspaceService.test.ts.
test('a corrected word reaches the finished line when the caret leaves it, and Undo opens the corrected line', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Pay teh rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay teh rent'))
  await user.keyboard('{Enter}Later')

  // Act: "teh" becomes "the", one letter at a time
  await user.click(note)
  act(() => note.setSelectionRange(13, 13))
  await user.keyboard('{Backspace}{Backspace}he')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent\nLater'))
  await new Promise((resolve) => setTimeout(resolve, 600))

  // Assert: a word in the making is nobody's record
  expect(await finishedWords(host)).toEqual(['Pay teh rent'])

  // Act
  act(() => {
    note.setSelectionRange(24, 24)
    fireEvent.select(note)
  })

  // Assert
  await waitFor(async () =>
    expect(await finishedWords(host)).toEqual(['Pay the rent']),
  )

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Open the line again: Pay the rent' }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('Pay the rent\nLater'))
})

test('a corrected word reaches the finished line also when another category opens', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Pay teh rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay teh rent'))
  act(() => note.setSelectionRange(13, 13))
  await user.keyboard('{Backspace}{Backspace}he')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))

  // Act
  await user.click(screen.getByRole('combobox', { name: /Writing category/ }))
  await user.click(await screen.findByRole('option', { name: /Category 2/ }))

  // Assert
  await waitFor(() => expect(note).toHaveValue(''))
  expect(await finishedWords(host)).toEqual(['Pay the rent'])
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

// Value: protects=correcting an older finished line right after another one was finished; fails_when=the letter starts a new line
// there; no_claim=the new line behind the line that was just finished, see editorInput.test.tsx.
test('a letter behind another finished line corrects that line', async () => {
  // Arrange
  const insertText = vi.fn()
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: insertText,
  })
  cleanups.push(async () => {
    Reflect.deleteProperty(document, 'execCommand')
  })
  const { user, note } = await openEditor()
  await user.keyboard('One{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One'))
  await user.keyboard('{Enter}Two{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
  const type = (data: string): void => {
    fireEvent.keyDown(note, { key: data })
    fireEvent(
      note,
      Object.assign(new Event('textInput', { bubbles: true }), { data }),
    )
  }

  // Act
  act(() => {
    note.setSelectionRange(9, 9)
    fireEvent.select(note)
  })
  type('!')

  // Assert
  expect(insertText).not.toHaveBeenCalled()

  // Act
  act(() => {
    note.setSelectionRange(19, 19)
    fireEvent.select(note)
  })
  type('T')

  // Assert
  expect(insertText).toHaveBeenCalledExactlyOnceWith('insertText', false, '\n')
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

// Value: protects=going on writing after a look into a menu; fails_when=Escape leaves the focus on the button, where the next letters are
// lost; no_claim=somebody who comes with the Tab key, who stays at the button.
test.each([
  { button: /^Writing category/, role: 'combobox' },
  { button: 'Options and help', role: 'button' },
] as const)(
  'Escape in the menu of "$button" leads back to the note',
  async ({ button, role }) => {
    // Arrange
    const { user, note } = await openEditor()
    await user.keyboard('Water')
    await user.click(screen.getByRole(role, { name: button }))
    expect(note).not.toHaveFocus()

    // Act
    await user.keyboard('{Escape}')

    // Assert
    await waitFor(() => expect(note).toHaveFocus())

    // Act: the same with the keyboard
    const trigger = screen.getByRole(role, { name: button })
    act(() => trigger.focus())
    await user.keyboard('{Enter}')
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')

    // Assert
    await waitFor(() => expect(trigger).toHaveFocus())
  },
)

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
  await within(line()).findByText('Finished. It stays with today.')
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
  await within(line()).findByText('Finished. It stays with today.')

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
    await within(details).findByText('1 finished line has “rent” in it.'),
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
  await screen.findByText('“Pay the rent” is open again in General.')
  expect(note).toHaveValue('Pay the rent')

  // Act
  await user.click(screen.getByRole('button', { name: 'Finish again' }))

  // Assert
  expect(
    await screen.findByText('Finished again, with its old time.'),
  ).toBeVisible()
  expect(note).toHaveValue('- [x] Pay the rent')
  const { completions } = await host.undoHistory(0, 0, 20, '')
  expect(completions.map((line) => line.completedAt)).toEqual([completedAt])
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
  await screen.findByText('“Read” is open again in Category 2.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Finish again' }))

  // Assert
  expect(
    await screen.findByText('Finished again, with its old time.'),
  ).toBeVisible()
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
  await user.click(
    await within(line()).findByRole('button', {
      name: 'Undo the last finished line',
    }),
  )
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
test('the browser may not undo or redo steps itself, and Edit ▸ Undo and Redo take the steps of the note', async () => {
  // Arrange
  const { user, note } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))
  await user.keyboard('{End}{Enter}B')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent\nB'))
  /** Asks like Chromium does before a step, and answers whether it may go on. */
  const mayStep = (inputType: string): boolean =>
    note.dispatchEvent(
      new InputEvent('beforeinput', { inputType, cancelable: true }),
    )

  // Act / Assert
  for (const text of ['- [x] Pay the rent', 'Pay the rent', '', '']) {
    expect(mayStep('historyUndo')).toBe(false)
    await waitFor(() => expect(note).toHaveValue(text))
  }
  for (const text of [
    'Pay the rent',
    '- [x] Pay the rent',
    '- [x] Pay the rent\nB',
    '- [x] Pay the rent\nB',
  ]) {
    expect(mayStep('historyRedo')).toBe(false)
    await waitFor(() => expect(note).toHaveValue(text))
  }
})

// Value: protects=writing that was deleted; fails_when=Command+Z stops at a finished line and the words from before it are lost; no_claim=none beyond protects.
test('Command+Z brings a deleted paragraph back, also after another line was finished', async () => {
  // Arrange
  const { user, note } = await openEditor({
    notes: { 1: 'A long paragraph\nTea' },
  })
  note.setSelectionRange(0, 17)
  await user.keyboard('{Backspace}')
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Tea'))

  // Act
  await user.keyboard('{Meta>}zz{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('A long paragraph\nTea'))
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
  await user.click(await screen.findByRole('button', { name: 'Move' }))
  await within(details).findByText('Category 2')
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Finish again' }))

  // Assert
  await screen.findByText('Finished again, with its old time.')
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
  const moveCaret = (place: number): void =>
    act(() => {
      note.setSelectionRange(place, place)
      document.dispatchEvent(new Event('selectionchange'))
    })
  moveCaret(note.value.length)
  expect(offer()).toBeVisible()

  // Act
  moveCaret(14)

  // Assert
  expect(offer()).toBeNull()
})

// Value: protects=taking back what was done in one go; fails_when=Undo after a selection opens only its last line; no_claim=what Command+Z does, which goes one by one.
test('several lines that were finished together are counted, and Undo opens all of them', async () => {
  // Arrange
  const { user, note, line } = await openEditor({ notes: { 1: 'A\nB\nC' } })
  act(() => note.setSelectionRange(0, 5))
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await within(line()).findByText('3 lines finished. They stay with today.')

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
  await within(line()).findByText('2 lines finished. They stay with today.')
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
  expect(
    await within(line()).findByText('2 lines finished. They stay with today.'),
  ).toBeVisible()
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
  await user.click(await screen.findByRole('button', { name: 'Move' }))
  await within(details).findByText('Category 2')
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  const send = command.getMockImplementation()!
  command.mockImplementation(async (generation, input) =>
    input.type === 'moveCompletion'
      ? { ok: false, reason: 'category-unavailable' }
      : send(generation, input),
  )

  // Act
  await user.click(await screen.findByRole('button', { name: 'Finish again' }))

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
  await within(line()).findByText('2 lines finished. They stay with today.')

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

// Value: protects=Command+Z in Details, where the last thing was an Undo; fails_when=nothing happens, or the letters in the search field go; no_claim=Undo for a move, which has the same button.
test('Command+Z in Details takes back the Undo that was just pressed', async () => {
  // Arrange
  const { user, note, host } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  await user.click(await within(details).findByRole('button', { name: 'Undo' }))
  await screen.findByText('“Water the plants” is open again in General.')
  expect(await finishedWords(host)).toEqual([])

  // Act
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  await screen.findByText('Finished again, with its old time.')
  expect(await finishedWords(host)).toEqual(['Water the plants'])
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

// Value: protects=the record of a line that is under a decision; fails_when=a refused press takes only the check mark away, and Details keeps the line; no_claim=the decision itself.
test('a check mark whose record cannot be opened now stays, and the line below the note says why', async () => {
  // Arrange
  const { user, note, command, line } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  const answer = command.getMockImplementation()!
  command.mockImplementation(async (generation, input) =>
    input.type === 'undo'
      ? { ok: false, reason: 'conflict-open' }
      : answer(generation, input),
  )

  // Act
  await user.click(
    screen.getByRole('button', {
      name: 'Open the line again: Water the plants',
    }),
  )

  // Assert
  await waitFor(() =>
    expect(line()).toHaveTextContent(
      'This record changed on the server. Compare both versions first.',
    ),
  )
  expect(note).toHaveValue('- [x] Water the plants')
})

test('Command+Z and Shift+Command+Z say so when there is nothing left to take back or to do again', async () => {
  // Arrange
  const { user, line } = await openEditor()

  // Act / Assert
  await user.keyboard('{Meta>}z{/Meta}')
  await waitFor(() =>
    expect(line()).toHaveTextContent('There is nothing left to undo.'),
  )
  await user.keyboard('{Meta>}{Shift>}z{/Shift}{/Meta}')
  await waitFor(() =>
    expect(line()).toHaveTextContent('There is nothing left to redo.'),
  )
})

// Value: protects=the lines below the pressed one; fails_when=a double click on Undo opens two lines, and only one of them can be finished again; no_claim=the time of a double click in System Settings.
test('a double click on Undo in Details opens one line', async () => {
  // Arrange
  const { user, note, host } = await openEditor({ notes: { 1: 'One\nTwo' } })
  note.setSelectionRange(0, 7)
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] One\n- [x] Two'))
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const details = await screen.findByRole('region', { name: 'Details' })
  const [first, second] = await within(details).findAllByRole('button', {
    name: 'Undo',
  })

  await waitFor(() => expect(first).toBeEnabled())

  // Act
  fireEvent.click(first!, { detail: 1, clientX: 400, clientY: 200 })
  fireEvent.click(second!, { detail: 1, clientX: 401, clientY: 202 })

  // Assert
  await screen.findByText(/ is open again in /)
  expect((await host.undoHistory(0, 0, 20, '')).total).toBe(1)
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

// Value: protects=the Edit menu, and the tools of agents, for somebody without the key; fails_when=Edit ▸ Redo does nothing because Chromium has no step, or a word in a search is not taken back but a line of the note; no_claim=how main sends it, see requestStep.test.ts.
test('Edit ▸ Undo and Redo take the steps of the note, and in Details the result of the last action', async () => {
  // Arrange
  const { user, note, chooseStep } = await openEditor()
  await user.keyboard('Pay the rent{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))

  // Act / Assert
  act(() => chooseStep('undo'))
  await waitFor(() => expect(note).toHaveValue('Pay the rent'))
  act(() => chooseStep('redo'))
  await waitFor(() => expect(note).toHaveValue('- [x] Pay the rent'))

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await screen.findByRole('button', { name: 'Finish again' })
  act(() => chooseStep('undo'))

  // Assert
  await screen.findByText('Finished again, with its old time.')
  expect(note).toHaveValue('- [x] Pay the rent')
})

// Value: protects=finding an old line from the keyboard; fails_when=Command+F does nothing in the note or in Details, or Details asks for a search when nobody wants one; no_claim=what the search finds.
test('Command+F opens Details with its search, and Details opens without it the next time', async () => {
  // Arrange
  const { user } = await openEditor({ notes: { 1: 'Water the plants' } })
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Act
  await user.keyboard('{Meta>}f{/Meta}')

  // Assert
  const search = await screen.findByRole('searchbox', {
    name: 'Search finished lines',
  })
  await waitFor(() => expect(search).toHaveFocus())

  // Act
  await user.click(screen.getByRole('button', { name: 'Back to note' }))
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  await screen.findByRole('button', { name: 'Undo' })
  expect(screen.queryByRole('searchbox')).toBeNull()
})

// Value: protects=the words of a line that was just finished; fails_when=the next thing is typed into the middle of them; no_claim=the browser's own insert, see line-marks.test.ts.
test('after Command+Return in the middle of a line, the next letters begin a new line, unless the caret moved', async () => {
  // Arrange
  const insertText = vi.fn()
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: insertText,
  })
  cleanups.push(async () => {
    Reflect.deleteProperty(document, 'execCommand')
  })
  const { user, note } = await openEditor({
    notes: { 1: 'Water the plants\nCall Ada\nLater' },
  })
  const finishAt = async (caret: number, text: string): Promise<void> => {
    act(() => {
      note.setSelectionRange(caret, caret)
      fireEvent.select(note)
    })
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    await waitFor(() => expect(note).toHaveValue(text))
  }
  const type = (data: string): void => {
    fireEvent.keyDown(note, { key: data })
    fireEvent(
      note,
      Object.assign(new Event('textInput', { bubbles: true }), { data }),
    )
  }
  await finishAt(5, '- [x] Water the plants\nCall Ada\nLater')

  // Act
  type('B')

  // Assert: behind the words, whose end is at 22.
  expect(insertText).toHaveBeenCalledExactlyOnceWith('insertText', false, '\n')
  expect(note.selectionStart).toBe(22)

  // Act: somebody finishes the next line, and goes back into its words.
  insertText.mockClear()
  await finishAt(27, '- [x] Water the plants\n- [x] Call Ada\nLater')
  act(() => {
    note.setSelectionRange(31, 31)
    fireEvent.select(note)
  })
  type('B')

  // Assert
  expect(insertText).not.toHaveBeenCalled()
})

test('"Finish again" beside the note finishes the line that was just opened', async () => {
  // Arrange
  const { user, note, line } = await openEditor()
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await user.keyboard('{Meta>}z{/Meta}')

  // Act
  await user.click(
    await within(line()).findByRole('button', { name: 'Finish again' }),
  )

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  expect(note).toHaveFocus()
})
