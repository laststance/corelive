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
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 0,
    sync,
    workspace: await worker.call('open', null),
  }
  const listeners = new Set<(next: OfflineEditorSnapshot) => void>()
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
    undoHistory: async (_generation, offset, limit) =>
      worker.call('undoHistory', { offset, limit }),
    recoveryCopies: async (_generation, offset, limit) =>
      worker.call('recoveryCopies', { offset, limit }),
    year: async (_generation, query) => worker.call('finishedYear', query),
    yearDay: async (_generation, query) => worker.call('finishedDay', query),
    signIn: vi.fn(async () => undefined),
    openSettings: vi.fn(async () => undefined),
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
    spaces: {
      getVisibleOnAllWorkspaces: async () => false,
      setVisibleOnAllWorkspaces: async (enabled) => enabled,
    },
  }
  const store = new DurableEditorStore(host)
  render(<NativeEditor api={api} store={store} />)
  cleanups.push(async () => {
    store.disconnect()
    await worker.close()
    await rm(directory, { recursive: true })
  })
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
    /** The line below the note, with its button. */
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
    'Write one thing. ⌘ return finishes it.',
  )
  expect(line()).toHaveTextContent(/^Your writing stays on this Mac$/)

  // Act
  await user.keyboard('Water the plants')

  // Assert
  expect(line()).toHaveTextContent('Finish line⌘ return')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  await waitFor(() =>
    expect(line()).toHaveTextContent('Finished. It stays with today.Undo'),
  )
  expect(note).toHaveValue('- [x] Water the plants')
  await waitFor(
    () =>
      expect(line()).toHaveTextContent('⌥ space shows and hides this window'),
    { timeout: 5000 },
  )

  // Act
  for (const [index, words] of ['One', 'Two', 'Three'].entries()) {
    await user.keyboard(`{End}{Enter}${words}{Meta>}{Enter}{/Meta}`)
    await waitFor(() =>
      expect(note.value.match(/\[x\]/g)).toHaveLength(index + 2),
    )
  }

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent(/^Saved on this Mac$/), {
    timeout: 5000,
  })
}, 20_000)

// Value: protects=the key that everybody presses after a mistake; fails_when=Command+Z does nothing after a finish, or
// takes back the finish while the writer meant the letters typed since; no_claim=the undo of letters, which is the browser's own.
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
  expect(line()).toHaveTextContent('Restored to')

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
  await within(line()).findByRole('button', {
    name: 'Undo the last finished line',
  })
  await user.keyboard('{End}!')
  const before = command.mock.calls.filter(([, { type }]) => type === 'undo')
  await user.keyboard('{Meta>}z{/Meta}')

  // Assert
  expect(
    command.mock.calls.filter(([, { type }]) => type === 'undo'),
  ).toHaveLength(before.length)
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

// Value: protects=an account's waiting lines without a second list in the way; fails_when=they stand open above the finished lines, or cannot be read; no_claim=what sends them.
test('with an account, the lines that wait are one closed row below the finished lines', async () => {
  // Arrange
  const { user } = await openEditor({
    sync: {
      state: 'waiting',
      waitingCount: 1,
      lastSyncedAt: null,
      boundEmail: 'owner@example.com',
    },
  })
  await user.keyboard('Water the plants{Meta>}{Enter}{/Meta}')

  // Act
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  const details = await screen.findByRole('region', { name: 'Details' })
  const heading = await within(details).findByRole('heading', {
    name: '1 not on CoreLive Dashboard yet',
  })
  const row = heading.closest('details')
  expect(row).not.toHaveAttribute('open')
  expect(
    within(details)
      .getAllByRole('heading', { level: 3 })
      .map(({ textContent }) => textContent),
  ).toEqual(['Finished lines', '1 not on CoreLive Dashboard yet'])

  // Act
  await user.click(heading)

  // Assert
  expect(row).toHaveAttribute('open')
  expect(within(row!).getByText('Waits to sync')).toBeVisible()
})

// Value: protects=the settings that left the header; fails_when=one of them, or the way to all others, is not behind ⋯; no_claim=what main does with them.
test('"Window options" changes the opacity and opens Settings', async () => {
  // Arrange
  const { user, setOpacity, host } = await openEditor()

  // Act
  await user.click(screen.getByRole('button', { name: 'Window options' }))
  const options = screen.getByRole('dialog', { name: 'Window options' })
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
  expect(screen.queryByRole('dialog', { name: 'Window options' })).toBeNull()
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

// Value: protects=no promise that a key finishes a line where it does not; fails_when=the hint stands in a category for notes; no_claim=the key itself, see editorInput.test.tsx.
test('a category for notes gives no hint about finishing a line', async () => {
  // Arrange
  const { user, line } = await openEditor({ notesOnlyCategories: [1] })

  // Act
  await user.keyboard('A long thought')

  // Assert
  await waitFor(() => expect(line()).toHaveTextContent(/^Saved on this Mac$/))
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
test('"Finish line" finishes the line with the caret', async () => {
  // Arrange
  const { user, line, note } = await openEditor()
  await user.keyboard('Water the plants')

  // Act
  await user.click(within(line()).getByRole('button', { name: /^Finish line/ }))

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
  await within(line()).findByText(/^Restored to/)

  // Act
  await user.keyboard('{Meta>}{Shift>}Z{/Shift}{/Meta}')

  // Assert
  await waitFor(() => expect(note).toHaveValue('- [x] Water the plants'))
})
