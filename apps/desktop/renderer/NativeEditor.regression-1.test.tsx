// @vitest-environment happy-dom
// Regression: ISSUE-001 — first-open and revealed editor must accept keyboard writing.
// Found by /qa on 2026-10-22
// Report: .gstack/qa-reports/run-20261021T164545Z-offline-editor/scope.md
import '@testing-library/jest-dom/vitest'
import type { AppPlace } from '@corelive/desktop-contract/app-place'
import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type {
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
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
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'

import { DurableEditorStore } from './editor/DurableEditorStore'
import { SharedEditorSurface } from './editor/SharedEditorSurface'
import { NativeEditor } from './NativeEditor'

const stores: DurableEditorStore[] = []
const LOCAL_ONLY_SYNC: OfflineSyncStatus = {
  state: 'local-only',
  waitingCount: 0,
  lastSyncedAt: null,
  boundEmail: null,
}
const originalMatchMedia = window.matchMedia
afterEach(() => {
  window.matchMedia = originalMatchMedia
  document.documentElement.removeAttribute('data-theme')
  cleanup()
  for (const store of stores.splice(0)) store.disconnect()
  vi.useRealTimers()
})

/** Supplies only synthetic preload values; this regression tests DOM focus, not IPC or disk persistence.
 * @example const fixture = mountEditor()
 */
function mountEditor(
  phase: 'ready' | 'opening' = 'ready',
  paginated = false,
  removed = false,
  showStatus = true,
  theme = 'light',
  syncStatus: OfflineSyncStatus = LOCAL_ONLY_SYNC,
  placeholderName?: string,
  selectPlaceholder = false,
  place: AppPlace = { needsMove: false, isMoving: false, message: null },
  update: AppUpdate | null = null,
) {
  const shown = new Set<Parameters<OfflineEditorAPI['onShown']>[0]>()
  const fileOpened = new Set<() => void>()
  const changed = new Set<Parameters<OfflineEditorAPI['subscribe']>[0]>()
  const flushes = new Set<Parameters<OfflineEditorAPI['onFlush']>[0]>()
  const snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 1,
    sync: syncStatus,
    workspace: {
      ownerId: 'synthetic-focus-account',
      revision: 0,
      // A migration can leave the selection on a placeholder whose category no longer exists.
      selectedCategoryId: selectPlaceholder
        ? '00000000-0000-4000-8000-0000000000a2'
        : '00000000-0000-4000-8000-0000000000a1',
      categories: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          name: 'General',
          color: 'blue',
          parentId: null,
          isDefault: true,
          removed,
          historical: false,
          notesOnly: false,
          file: null,
          fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
        },
        // A migration-created placeholder that Settings > Categories also hides.
        ...(placeholderName
          ? [
              {
                id: '00000000-0000-4000-8000-0000000000a2',
                name: placeholderName,
                color: 'blue' as const,
                parentId: null,
                isDefault: false,
                removed: false,
                historical: true,
                notesOnly: false,
                file: null,
                fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
              },
            ]
          : []),
      ],
      preferences: {
        revision: 0,
        theme,
        settings: UserSettingsStateSchema.parse({
          liveEditorShowStatusBar: showStatus,
        }),
      },
      draft: {
        revision: 0,
        rows: [
          { id: '00000000-0000-4000-8000-000000000001', text: 'Saved writing' },
        ],
      },
      pendingCount: 0,
      blockedCount: 0,
      dailyLines: { categoryId: null, lines: [] },
      recentUndo: [],
      eligibleUndoCount: 0,
      checkpoint: null,
      today: {
        day: '2026-10-22',
        timezone: 'Asia/Tokyo',
        total: 0,
        deviceTotal: 0,
        scope: 'device',
        stale: true,
        confirmedAt: null,
        lastAccountTotal: null,
      },
      nextClearAt: null,
      nextUndoAt: null,
      categoryMoves: {},
      binding: null,
      recoveryCopyCount: 0,
      needsALookCount: 0,
    },
  }
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () =>
      phase === 'opening' ? { phase, generation: 1 } : snapshot,
    draft: async () => ({
      categoryId: '00000000-0000-4000-8000-0000000000a1',
      draft: snapshot.workspace.draft,
    }),
    command: async () => ({ ok: false, reason: 'unused-in-focus-test' }),
    retry: async () => undefined,
    details: async () => ({ total: paginated ? 21 : 0, records: [] }),
    finishedLine: async () => null,
    undoHistory: async () => ({
      total: 0,
      completions: [],
      waitingIds: [],
      openedCount: 0,
    }),
    recoveryCopies: async () => ({ total: 0, copies: [] }),
    year: async () => ({ days: [], total: 0, isArchiveUnreadable: false }),
    yearDay: async () => ({ total: 0, lines: [], isArchiveUnreadable: false }),
    signIn: async () => undefined,
    openSettings: async () => undefined,
    openDocumentation: async () => undefined,
    showFiles: async () => undefined,
    syncDetails: async () => ({
      rows: [],
      history: [],
      migrationSummary: null,
      preservedBackups: [],
      dashboardOnlyCount: 0,
      recoveryCopyCount: 0,
    }),
    copyWriting: async () => true,
    export: async () => true,
    previewRecovery: async () => ({
      workspace: snapshot.workspace,
      savedAt: 0,
      notes: [],
      otherTextCount: 0,
      finishedLines: { count: 0, newest: null },
    }),
    recover: async () => false,
    subscribe: (listener) => {
      changed.add(listener)
      return () => changed.delete(listener)
    },
    onFlush: (listener) => {
      flushes.add(listener)
      return () => flushes.delete(listener)
    },
    replyFlush: async () => true,
    onShown: (listener) => {
      shown.add(listener)
      return () => shown.delete(listener)
    },
    onFileOpened: (listener) => {
      fileOpened.add(listener)
      return () => fileOpened.delete(listener)
    },
    onRevealed: () => () => undefined,
    onOpenYear: () => () => undefined,
    onOpenDetails: () => () => undefined,
    onFinishLine: () => () => undefined,
  }
  const api: LiveEditorAPI = {
    workspace: host,
    update: {
      read: async () => update,
      download: async () => true,
      restart: async () => true,
      dismiss: async () => undefined,
      onChanged: () => () => undefined,
    },
    place: {
      read: async () => place,
      move: async () => undefined,
      onChanged: () => () => undefined,
    },
    window: {
      close: async () => undefined,
      getOpacity: async () => 1,
      getShortcut: async () => 'Alt+Space',
      setOpacity: async () => undefined,
      getBounds: async () => null,
      setBounds: async () => undefined,
    },
    spaces: {
      getVisibleOnAllWorkspaces: async () => false,
      setVisibleOnAllWorkspaces: async (enabled) => enabled,
    },
  }
  const store = new DurableEditorStore(host)
  stores.push(store)
  render(<NativeEditor api={api} store={store} />)
  return {
    host,
    api,
    store,
    flush: (requestId: string): void => {
      for (const listener of flushes) listener({ requestId, generation: 1 })
    },
    show: (requestId?: string): void => {
      for (const listener of shown) listener(requestId)
    },
    /** Sends a new state, as main does after every change. */
    publish: (next: OfflineEditorSnapshot): void => {
      for (const listener of changed) listener(next)
    },
    openFile: (): void => {
      for (const listener of fileOpened) listener()
    },
  }
}

test('a definite save rejection shows Retry and Copy writing instead of an endless saving state', async () => {
  // Arrange
  const { host, store } = mountEditor()
  host.command = async () => ({ ok: false, reason: 'invalid-row' })
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })

  // Act
  fireEvent.change(field, { target: { value: 'Rejected writing' } })
  await act(async () => {
    await store.flush()
  })

  // Assert
  expect(screen.getByText('Not saved on this Mac')).toBeVisible()
  fireEvent.click(
    screen.getByRole('button', { name: /Not saved on this Mac. Open details/ }),
  )
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Copy writing' })).toBeVisible()
  expect(field).toHaveValue('Rejected writing')
})

test('opening a prepared offline editor focuses the preserved writing without a click', async () => {
  // Arrange / Act
  mountEditor()
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })

  // Assert
  expect(field).toBeVisible()
  expect(field).toHaveValue('Saved writing')
  await waitFor(() => expect(field).toHaveFocus())
})

test('Copy writing acknowledges the exact live text only after copying and clears Copied after two seconds', async () => {
  // Arrange
  const fixture = mountEditor()
  fixture.host.command = async () => ({ ok: false, reason: 'storage-failed' })
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })
  fireEvent.change(field, {
    target: { value: 'Unsaved line\nMore live writing' },
  })
  fireEvent.click(
    await screen.findByRole('button', {
      name: /Not saved on this Mac. Open details/,
    }),
  )
  const button = await screen.findByRole('button', { name: 'Copy writing' })
  let finishCopy: (copied: boolean) => void = () => undefined
  fixture.host.copyWriting = vi.fn(
    async () =>
      new Promise<boolean>((resolve) => {
        finishCopy = resolve
      }),
  )
  vi.useFakeTimers()

  // Act
  fireEvent.click(button)
  await act(async () => undefined)

  // Assert
  expect(fixture.host.copyWriting).toHaveBeenCalledWith(
    1,
    'Unsaved line\nMore live writing',
  )
  expect(screen.queryByText('Copied')).not.toBeInTheDocument()
  await act(async () => finishCopy(true))
  expect(screen.getByText('Copied')).toBeVisible()
  await act(async () => vi.advanceTimersByTimeAsync(1999))
  expect(screen.getByText('Copied')).toBeVisible()
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(screen.queryByText('Copied')).not.toBeInTheDocument()
  expect(field).toHaveValue('Unsaved line\nMore live writing')
})

test.each(['false', 'rejected'])(
  'Copy writing gives manual-copy guidance when the clipboard result is %s',
  async (result) => {
    // Arrange
    const fixture = mountEditor()
    fixture.host.command = async () => ({ ok: false, reason: 'storage-failed' })
    const field = await screen.findByRole('textbox', {
      name: 'Write one thing',
    })
    fireEvent.change(field, { target: { value: 'Writing still at risk' } })
    fireEvent.click(
      await screen.findByRole('button', {
        name: /Not saved on this Mac. Open details/,
      }),
    )
    const button = await screen.findByRole('button', { name: 'Copy writing' })
    fixture.host.copyWriting = async () => {
      if (result === 'rejected')
        throw new Error('Synthetic clipboard unavailable')
      return false
    }

    // Act
    fireEvent.click(button)

    // Assert
    expect(
      await screen.findByText(
        'Could not copy. Close Details, then select your writing and copy it.',
      ),
    ).toBeVisible()
    expect(screen.queryByText('Copied')).not.toBeInTheDocument()
    expect(field).toHaveValue('Writing still at risk')
  },
)

test('revealing the native editor returns focus to its writing while keeping the live caret', async () => {
  // Arrange
  const fixture = mountEditor()
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  field.setSelectionRange(3, 3)
  fireEvent.select(field)
  screen.getByRole('button', { name: 'Details' }).focus()

  // Act
  await act(async () => fixture.show())

  // Assert
  await waitFor(() => expect(field).toHaveFocus())
  expect(field.selectionStart).toBe(3)
})

// Value: protects=finding restored text; fails_when=the message names the task's category although its line went back to another note; no_claim=which note receives it, which DurableEditorStore covers.
test('Undo in Details names the note that received the text', async () => {
  // Arrange — the task was moved to a category that is not the one its line is in.
  const user = userEvent.setup()
  const fixture = mountEditor()
  fixture.host.undoHistory = async () => ({
    total: 1,
    waitingIds: [],
    openedCount: 0,
    completions: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        categoryId: '00000000-0000-4000-8000-0000000000b9',
        originalCategoryId: '00000000-0000-4000-8000-0000000000a1',
        title: 'Send the invoice',
        rawText: 'Send the invoice',
        lineId: '00000000-0000-4000-8000-000000000001',
        lineIndex: 0,
        completedAt: Date.UTC(2026, 9, 22),
        originalCompletedAt: Date.UTC(2026, 9, 22),
        timezone: 'Asia/Tokyo',
        revision: 1,
        undoUntil: Date.UTC(2026, 9, 22),
        cancelled: false,
        restored: false,
        remote: null,
        clearAfter: null,
        cleared: false,
      },
    ],
  })
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  fixture.host.command = async () => ({
    ok: true,
    generation: 1,
    revision: 1,
    workspace: snapshot.workspace,
    writtenDraft: {
      categoryId: '00000000-0000-4000-8000-0000000000a1',
      draft: snapshot.workspace.draft,
    },
  })
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: /^Undo/ }))

  // Assert
  expect(await screen.findByText('Open again in General')).toBeVisible()
})

/** Gives the editor "Reading" and "Work", each with a "Books", and one finished task in Reading's.
 * @example await showTwoBooks(fixture)
 */
async function showTwoBooks({
  host,
}: Pick<ReturnType<typeof mountEditor>, 'host'>): Promise<void> {
  const snapshot = await host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  const [general] = snapshot.workspace.categories
  const category = (id: string, name: string, parentId: string | null) => ({
    ...general!,
    id: `00000000-0000-4000-8000-0000000000${id}`,
    name,
    parentId: parentId && `00000000-0000-4000-8000-0000000000${parentId}`,
    isDefault: false,
  })
  snapshot.workspace.categories = [
    general!,
    category('b1', 'Reading', null),
    category('b2', 'Work', null),
    category('b3', 'Books', 'b1'),
    category('b4', 'Books', 'b2'),
  ]
  host.undoHistory = async () => ({
    total: 1,
    waitingIds: [],
    openedCount: 0,
    completions: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        categoryId: '00000000-0000-4000-8000-0000000000b3',
        originalCategoryId: '00000000-0000-4000-8000-0000000000b3',
        title: 'How trees grow https://example.com/trees',
        rawText: 'How trees grow https://example.com/trees',
        lineId: '00000000-0000-4000-8000-000000000001',
        lineIndex: 0,
        completedAt: Date.UTC(2026, 9, 22),
        originalCompletedAt: Date.UTC(2026, 9, 22),
        timezone: 'Asia/Tokyo',
        revision: 1,
        undoUntil: Date.UTC(2026, 9, 22),
        cancelled: false,
        restored: false,
        remote: null,
        clearAfter: null,
        cleared: false,
      },
    ],
  })
  host.command = async () => ({
    ok: true,
    generation: 1,
    revision: 1,
    workspace: snapshot.workspace,
    writtenDraft: {
      categoryId: '00000000-0000-4000-8000-0000000000b3',
      draft: snapshot.workspace.draft,
    },
  })
}

// Value: protects=moving a task to the right one of two categories with one name; fails_when=a name stands without its parent; no_claim=the order in the picker, which SharedCategoryPicker covers.
test('two categories with the same name are told apart in Details, in its list and in the result', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Change category' }),
  )

  // Assert
  expect(screen.getByText('Reading / Books')).toBeInTheDocument()
  expect(
    (await screen.findAllByRole('option')).map((option) =>
      option.getAttribute('aria-label'),
    ),
  ).toEqual(['General', 'Reading', 'Reading / Books', 'Work', 'Work / Books'])
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await screen.findByText('Open again in Reading / Books')).toBeVisible()
})

/** Moves the line of {@link showTwoBooks} to "Work" in Details, and waits for the message.
 * @example await moveToWork(user)
 */
async function moveToWork(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  await user.click(
    await screen.findByRole('button', { name: 'Change category' }),
  )
  await user.click(await screen.findByRole('option', { name: 'Work' }))
  return screen.findByText(
    '“How trees grow https://example.com/trees” moved from Reading / Books to Work.',
  )
}

// Value: protects=the next row from a second press, and the keyboard after Undo; fails_when=the row goes away, so that the next one comes under the pointer and under the focus; no_claim=what is visible, because happy-dom has no layout.
test('after Undo in Details the row stays, and its button finishes the line again', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const row = (
    await screen.findByText('How trees grow https://example.com/trees')
  ).closest('li')!

  // Act
  await user.click(within(row).getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await within(row).findByRole('status')).toHaveTextContent(
    'Open again in Reading / Books',
  )
  await waitFor(() =>
    expect(
      within(row).getByRole('button', { name: 'Finish again' }),
    ).toHaveFocus(),
  )
  await user.tab()
  expect(within(row).getByRole('button', { name: 'Open note' })).toHaveFocus()
})

// Value: protects=the keyboard after a message is put away; fails_when=the focus falls on the page, where Escape does not close Details; no_claim=none beyond protects.
test('after a message in Details is dismissed, Escape still closes Details', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const message = await moveToWork(user)

  // Act
  await user.click(screen.getByRole('button', { name: 'Dismiss message' }))

  // Assert
  expect(message).not.toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(
    await screen.findByRole('textbox', { name: 'Write one thing' }),
  ).toBeVisible()
})

// Value: protects=where the keyboard starts in Details; fails_when=the result of an earlier action takes the focus from the title; no_claim=none beyond protects.
test('opening Details again starts at its title, also with an earlier result below', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await moveToWork(user)
  await user.click(screen.getByRole('button', { name: 'Back to note' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Assert
  expect(
    screen.getByText(/ moved from Reading \/ Books to Work\.$/),
  ).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Details' })).toHaveFocus()
})

// Value: protects=knowing that an Undo far down in the list failed; fails_when=the reason stands inside the lists, where scrolling hides it; no_claim=what is visible, because happy-dom has no layout.
test('the reason for a failed Undo stands below the lists', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  fixture.host.command = async () => ({ ok: false, reason: 'invalid-row' })
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Undo' }))

  // Assert
  const lists = screen.getByRole('region', { name: 'Details' })
  // The tooltip tells the row from the header's text for screen readers.
  const reason = await screen.findByTitle(/^That change could not be applied/)
  expect(reason).toHaveTextContent(
    'That change could not be applied. Your writing is still saved.',
  )
  expect(reason).toBeVisible()
  expect(lists).not.toContainElement(reason)
})

/** Drops the focus as Chrome does when the pressed button goes off.
 * happy-dom leaves it there, and ignores `blur()` on a button that is off.
 * @example dropFocus(screen.getByRole('button', { name: 'Undo' }))
 */
function dropFocus(button: HTMLButtonElement): void {
  button.disabled = false
  button.blur()
  button.disabled = true
}

// Value: protects=the keyboard after an Undo that failed; fails_when=the focus stays on the page, where Escape does not close Details; no_claim=that Chrome drops the focus of a button that goes off, which was seen in the built app.
test('after a failed Undo, Escape still closes Details', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  fixture.host.command = async () => {
    await promise
    return { ok: false, reason: 'invalid-row' }
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const undo = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Undo',
  })
  await user.click(undo)
  dropFocus(undo)
  expect(document.body).toHaveFocus()

  // Act
  answer()
  await screen.findByTitle(/^That change could not be applied/)
  await user.keyboard('{Escape}')

  // Assert
  expect(
    await screen.findByRole('textbox', { name: 'Write one thing' }),
  ).toBeVisible()
})

// Value: protects=knowing whether the last Undo worked; fails_when=the good result of the action before stands beside its error; no_claim=none beyond protects.
test('a failed Undo puts away the result of the action before', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const message = await moveToWork(user)
  fixture.host.command = async () => ({ ok: false, reason: 'invalid-row' })

  // Act: the one in the row, and not the one of the message.
  await user.click(
    screen.getByRole('button', { name: 'Undo', description: /How trees grow/ }),
  )

  // Assert
  expect(
    await screen.findByTitle(/^That change could not be applied/),
  ).toBeVisible()
  expect(message).not.toBeInTheDocument()
})

// Value: protects=someone who works on while an Undo takes long; fails_when=its late result takes the focus in Details that was opened again; no_claim=none beyond protects.
test('a slow Undo leaves the focus alone in Details that was opened again', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  const { command } = fixture.host
  fixture.host.command = async (...sent) => {
    await promise
    return command(...sent)
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await user.click(screen.getByRole('button', { name: 'Back to note' }))
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const close = screen.getByRole('button', { name: 'Back to note' })
  close.focus()

  // Act
  answer()

  // Assert
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled(),
  )
  expect(close).toHaveFocus()
})

// Value: protects=someone who presses another button while an Undo takes long; fails_when=the late result takes the focus from that button; no_claim=none beyond protects.
test('a slow Undo leaves the focus on a button that was pressed after it', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  fixture.host.recoveryCopies = async () => ({
    total: 1,
    copies: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        categoryId: '00000000-0000-4000-8000-0000000000b3',
        text: 'An earlier note',
        reason: 'conflict',
        createdAt: Date.UTC(2026, 9, 22),
      },
    ],
  })
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  const { command } = fixture.host
  fixture.host.command = async (...sent) => {
    await promise
    return command(...sent)
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const undo = await screen.findByRole<HTMLButtonElement>('button', {
    name: 'Undo',
  })
  await user.click(undo)
  dropFocus(undo)
  const copy = screen.getByRole('button', { name: 'Copy this text' })
  await user.click(copy)

  // Act
  answer()

  // Assert
  expect(await screen.findByText('Open again in Reading / Books')).toBeVisible()
  expect(copy).toHaveFocus()
})

// Value: protects=knowing which action a result belongs to; fails_when=the result of an earlier move is still there after another action was begun; no_claim=none beyond protects.
test('beginning another action puts away the result of the last one', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const message = await moveToWork(user)

  // Act
  await user.click(
    screen.getByRole('button', { name: 'Undo', description: /How trees grow/ }),
  )

  // Assert
  await screen.findByText('Open again in Reading / Books')
  expect(message).not.toBeInTheDocument()
})

// Value: protects=knowing that the writing was copied, also when saving fails again meanwhile; fails_when=the failed save puts away "Copied"; no_claim=that both texts fit above the footer, which was measured in the built app because happy-dom has no layout.
test('a save that fails again leaves "Copied" where it is', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  const command = vi.fn<typeof fixture.host.command>(async () => ({
    ok: false,
    reason: 'storage-failed',
  }))
  fixture.host.command = command
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })
  await user.type(field, ' and more')
  await user.click(
    await screen.findByRole('button', { name: /^Not saved on this Mac/ }),
  )
  await user.click(await screen.findByRole('button', { name: 'Copy writing' }))
  const copied = await screen.findByText('Copied')
  const triesBefore = command.mock.calls.length

  // Act
  await user.click(screen.getByRole('button', { name: /^Retry/ }))

  // Assert
  await waitFor(() =>
    expect(command.mock.calls.length).toBeGreaterThan(triesBefore),
  )
  expect(await screen.findByTitle(/^Could not save/)).toBeVisible()
  expect(copied).toBeVisible()
})

// Value: protects=the keyboard when a short message goes away by itself; fails_when=the focus falls on the page, where Escape does not close Details; no_claim=none beyond protects.
test('after "Copied" goes away with its focused button, Escape still closes Details', async () => {
  // Arrange — the writing was saved in the end, so no error is left either.
  const fixture = mountEditor()
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  fixture.host.command = async () => ({ ok: false, reason: 'storage-failed' })
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })
  fireEvent.change(field, { target: { value: 'Saved writing and more' } })
  fireEvent.click(
    await screen.findByRole('button', { name: /^Not saved on this Mac/ }),
  )
  const copy = await screen.findByRole('button', { name: 'Copy writing' })
  const retry = screen.getByRole('button', { name: /^Retry/ })
  vi.useFakeTimers()
  fireEvent.click(copy)
  await act(async () => undefined)
  fixture.host.command = async (_generation, command) => {
    const draft = {
      revision: 1,
      rows: command.type === 'save' ? command.rows : [],
    }
    return {
      ok: true,
      generation: 1,
      revision: 1,
      workspace: { ...snapshot.workspace, draft },
      writtenDraft: {
        categoryId: '00000000-0000-4000-8000-0000000000a1',
        draft,
      },
    }
  }
  fireEvent.click(retry)
  await act(async () => vi.advanceTimersByTimeAsync(500))
  expect(screen.queryByTitle(/^Could not save/)).toBeNull()
  screen.getByRole('button', { name: 'Dismiss message' }).focus()

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(2000))

  // Assert
  expect(screen.queryByText('Copied')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Details' })).toHaveFocus()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(field).toBeVisible()
})

/** Lets CoreLive Dashboard refuse the category of the line of {@link showTwoBooks}, so that Details asks for another one.
 * @example await refuseItsCategory(fixture)
 */
async function refuseItsCategory(
  fixture: Pick<ReturnType<typeof mountEditor>, 'host'>,
): Promise<void> {
  const [completion] = (await fixture.host.undoHistory(1, 0, 20, ''))
    .completions
  fixture.host.details = async () => ({
    total: 1,
    records: [
      {
        completion: completion!,
        entry: {
          state: 'blocked',
          failure: 'category-removed',
          operation: {
            operationId: '00000000-0000-4000-8000-0000000000f1',
            completionId: '00000000-0000-4000-8000-0000000000d1',
            deviceId: '00000000-0000-4000-8000-0000000000f2',
            revision: 1,
            expectedRemoteRevision: 0,
            kind: 'create',
            title: 'How trees grow https://example.com/trees',
            completedAt: Date.UTC(2026, 9, 22),
            originalCompletedAt: Date.UTC(2026, 9, 22),
            timezone: 'Asia/Tokyo',
            categoryId: '00000000-0000-4000-8000-0000000000b3',
          },
        },
      },
    ],
  })
}

// Value: protects=the other writing of a category that took over a deleted one; fails_when="Choose category" for one task moves the whole category, or leaves out the one the task is in now; no_claim=the refusal in the workspace, which WorkspaceArchive covers.
test('"Choose category" for a task in a category that is still in use moves only that task', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await refuseItsCategory(fixture)
  const sent = vi.fn(fixture.host.command)
  fixture.host.command = sent
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Choose category' }),
  )
  expect(screen.getByRole('dialog', { name: 'Choose category' })).toBeVisible()
  await user.click(await screen.findByRole('button', { name: 'Move' }))

  // Assert — the category that took over is offered first, and it alone goes with the task.
  await waitFor(() =>
    expect(sent.mock.calls.map(([, command]) => command)).toMatchObject([
      {
        type: 'moveCompletion',
        categoryId: '00000000-0000-4000-8000-0000000000b3',
      },
    ]),
  )
})

// Value: protects=knowing whether the writing is safe; fails_when=a refusal offers "Copy writing" as if it were not saved, or a failed save does not; no_claim=what the workspace refuses.
test.each([
  {
    reason: 'conflict-open',
    message: 'This record changed on the server. Compare both versions first.',
    copies: 0,
  },
  {
    reason: 'storage-failed',
    message: 'Could not save writing on this Mac. Retry or copy your writing.',
    copies: 1,
  },
])(
  'the category dialog offers "Copy writing" only when saving failed: $reason',
  async ({ reason, message, copies }) => {
    // Arrange
    const user = userEvent.setup()
    const fixture = mountEditor()
    await showTwoBooks(fixture)
    await refuseItsCategory(fixture)
    fixture.host.command = async () => ({ ok: false, reason })
    await user.click(await screen.findByRole('button', { name: 'Details' }))
    await user.click(
      await screen.findByRole('button', { name: 'Choose category' }),
    )

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Destination category' }),
      'Work',
    )

    // Act
    await user.click(await screen.findByRole('button', { name: 'Move' }))

    // Assert
    const dialog = screen.getByRole('dialog', { name: 'Choose category' })
    expect(await within(dialog).findByText(message)).toBeVisible()
    expect(
      within(dialog).queryAllByRole('button', { name: 'Copy writing' }),
    ).toHaveLength(copies)
  },
)

// Value: protects=the keyboard after a command that shows no result; fails_when=its button, which is off while it runs, leaves the focus on the page, where Escape does not close Details; no_claim=that Chrome drops the focus of a button that goes off, which was seen in the built app.
test('after "Retry sync" the focus is back on its button, also when an error went away', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  const { command, undoHistory } = fixture.host
  const [completion] = (await undoHistory(1, 0, 20, '')).completions
  fixture.host.details = async () => ({
    total: 1,
    records: [
      {
        completion: completion!,
        entry: {
          state: 'blocked',
          failure: 'dependency',
          operation: {
            operationId: '00000000-0000-4000-8000-0000000000f1',
            completionId: '00000000-0000-4000-8000-0000000000d1',
            deviceId: '00000000-0000-4000-8000-0000000000f2',
            revision: 1,
            expectedRemoteRevision: 0,
            kind: 'create',
            title: 'How trees grow https://example.com/trees',
            completedAt: Date.UTC(2026, 9, 22),
            originalCompletedAt: Date.UTC(2026, 9, 22),
            timezone: 'Asia/Tokyo',
            categoryId: '00000000-0000-4000-8000-0000000000b3',
          },
        },
      },
    ],
  })
  fixture.host.command = async () => ({ ok: false, reason: 'invalid-row' })
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await screen.findByTitle(/^That change could not be applied/)
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  fixture.host.command = async (...sent) => {
    await promise
    return command(...sent)
  }
  const retry = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Retry sync',
  })
  await user.click(retry)
  dropFocus(retry)

  // Act
  answer()

  // Assert
  await waitFor(() => expect(retry).toHaveFocus())
  expect(screen.queryByTitle(/^Could not save/)).toBeNull()
  await user.keyboard('{Escape}')
  expect(
    await screen.findByRole('textbox', { name: 'Write one thing' }),
  ).toBeVisible()
})

// Value: protects=knowing that the writing was copied while an Undo runs; fails_when=the Undo that fails later puts away "Copied"; no_claim=none beyond protects.
test('a slow Undo that fails leaves a newer result where it is', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  fixture.host.recoveryCopies = async () => ({
    total: 1,
    copies: [
      {
        id: '00000000-0000-4000-8000-0000000000e1',
        categoryId: '00000000-0000-4000-8000-0000000000b3',
        text: 'An earlier note',
        reason: 'conflict',
        createdAt: Date.UTC(2026, 9, 22),
      },
    ],
  })
  let answer = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    answer = resolve
  })
  fixture.host.command = async () => {
    await promise
    return { ok: false, reason: 'invalid-row' }
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await user.click(screen.getByRole('button', { name: 'Copy this text' }))
  await screen.findByText('Recovery copy copied.')

  // Act
  answer()

  // Assert
  expect(
    await screen.findByTitle(/^That change could not be applied/),
  ).toBeVisible()
  expect(screen.getByText('Recovery copy copied.')).toBeVisible()
})

// Value: protects=finding the note that got the line back; fails_when=the result names a category as it was called before the answer; no_claim=none beyond protects.
test('the result of an Undo has the name that the category has by then', async () => {
  // Arrange — the answer brings a new name for the parent.
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  const { command } = fixture.host
  fixture.host.command = async (...sent) => {
    const answer = structuredClone(await command(...sent))
    if (answer.ok && answer.workspace)
      answer.workspace.categories[1]!.name = 'Library'
    return answer
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Open again in Library / Books')).toBeVisible()
})

// Value: protects=moving the writing of the right one of two deleted categories; fails_when=its name stands without its parent; no_claim=none beyond protects.
test('a removed category is named with its parent, in the list and in its dialog', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  snapshot.workspace.categories.at(-1)!.removed = true
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Move writing' }))

  // Assert
  expect(screen.getByText('Work / Books')).toBeInTheDocument()
  expect(
    screen.getByText(/^This moves the writing of Work \/ Books to the end/),
  ).toBeVisible()
})

// Value: protects=telling two long file names apart; fails_when=the cut line has no tooltip with the whole name; no_claim=how a browser shows it.
test('the footer has the whole name of a file in its tooltip', async () => {
  // Arrange
  const fixture = mountEditor()
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  snapshot.workspace.categories[0]!.file = {
    path: '/Users/me/Documents/Quarterly planning notes final draft (2).md',
    hash: 'a'.repeat(64),
    crlf: false,
    bom: false,
    savedRevision: 0,
  }

  // Act
  const status = await screen.findByRole('status', { name: 'Writing status' })

  // Assert
  expect(
    within(status).getByTitle(
      'Saved on this Mac and in Quarterly planning notes final draft (2).md',
    ),
  ).toBeVisible()
})

// Value: protects=a name typed into the category form; fails_when=coming back to the window takes the focus and closes the form; no_claim=none beyond protects.
test('revealing the editor leaves an open category form and its text alone', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await user.click(await screen.findByRole('combobox', { name: /category/i }))
  await user.click(await screen.findByRole('option', { name: /new category/i }))
  const name = await screen.findByRole('textbox', { name: /name/i })
  await user.type(name, 'Garden')

  // Act
  await act(async () => fixture.show())

  // Assert
  expect(name).toBeVisible()
  expect(name).toHaveValue('Garden')
  expect(name).toHaveFocus()
})

test('only the matching reload release restores the writing caret after the field is enabled', async () => {
  // Arrange
  const fixture = mountEditor()
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  field.setSelectionRange(3, 3)
  await act(async () => fixture.flush('first'))
  await act(async () => fixture.flush('second'))
  const details = screen.getByRole('button', { name: 'Details' })
  details.focus()

  // Act and assert the stale release leaves the current focus and barrier intact.
  await act(async () => fixture.show('first'))
  expect(field).toBeDisabled()
  expect(details).toHaveFocus()

  // Act and assert typing can resume at the original caret without another click.
  await act(async () => fixture.show('second'))
  expect(field).toBeEnabled()
  expect(field).toHaveFocus()
  expect(field.selectionStart).toBe(3)
})

test('revealing an open Details panel keeps its focus instead of moving to the hidden writing field', async () => {
  // Arrange
  const fixture = mountEditor()
  await screen.findByRole('textbox', { name: 'Write one thing' })
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  const heading = await screen.findByRole('heading', {
    name: 'Details',
  })
  await waitFor(() => expect(heading).toHaveFocus())

  // Act
  await act(async () => fixture.flush('reload'))
  await act(async () => fixture.show('reload'))
  expect(heading).toHaveFocus()
  await act(async () => fixture.show())

  // Assert
  expect(heading).toHaveFocus()
})

// Regression: ISSUE-004 — a button that goes off while rows load must not strand focus outside Details.
// Found by /qa on 2026-10-22; Escape failed after returning to the first page.
test('showing more lines keeps keyboard focus in the panel so Escape returns to writing', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await showFinishedLines(fixture, () => 51)
  await user.click(screen.getByRole('button', { name: 'Details' }))
  const more = await screen.findByRole('button', { name: 'Show more' })
  more.focus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findByText('Task 51')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  await waitFor(() =>
    expect(
      screen
        .getByRole('region', { name: 'Details' })
        .contains(document.activeElement),
    ).toBe(true),
  )
  await user.keyboard('{Escape}')
  const field = await screen.findByRole('textbox', { name: 'Write one thing' })
  expect(field).toBeVisible()
  await waitFor(() => expect(field).toHaveFocus())
})

// Regression: ISSUE-004 — cancelling a programmatic repair must restore its opener.
test('cancelling a repair returns keyboard focus to the action that opened it', async () => {
  // Arrange
  mountEditor('ready', false, true)
  const details = await screen.findByRole('button', { name: 'Details' })
  fireEvent.click(details)
  const opener = await screen.findByRole('button', { name: 'Move writing' })
  opener.focus()
  fireEvent.click(opener)

  // Act
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))

  // Assert
  await waitFor(() => expect(opener).toHaveFocus())
})

test('hidden routine status retains writing, recovery access and the caret across Details', async () => {
  // Arrange
  const { host, store } = mountEditor('ready', false, false, false)
  host.command = async () => ({ ok: false, reason: 'storage-failed' })
  const field = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  field.setSelectionRange(3, 3)
  fireEvent.select(field)

  // Act
  fireEvent.change(field, { target: { value: 'Unsaved writing' } })
  await act(async () => {
    await store.flush()
  })
  const details = screen.getByRole('button', {
    name: /Not saved on this Mac. Open details/,
  })
  fireEvent.click(details)

  // Assert
  expect(
    screen.queryByRole('contentinfo', { name: 'Writing status' }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy writing' })).toBeVisible()
  expect(field).not.toBeVisible()
  expect(field).toHaveValue('Unsaved writing')
  fireEvent.keyDown(screen.getByRole('heading', { name: 'Details' }), {
    key: 'Escape',
  })
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toBe(field)
  expect(field).toBeVisible()
  await waitFor(() => expect(field).toHaveFocus())
})

test('the LiveEditor header leaves its empty control-row space available for window dragging', () => {
  // Arrange
  const markup = renderToStaticMarkup(
    <SharedEditorSurface
      windowOptions={null}
      textareaProps={{ value: '', onChange: vi.fn() }}
      categoryCount={1}
      categoryPicker={null}
      settings={UserSettingsStateSchema.parse({})}
      nativeHeader={<button type="button">Details</button>}
      isCategoryListPending={false}
      isCategoryListError={false}
      isLiveEditorConfigReady
      activeCategoryId="00000000-0000-4000-8000-0000000000a1"
      isNoteFieldDisabled={false}
      handleKeepLineClick={vi.fn()}
      closeWindow={vi.fn()}
    />,
  )

  // Act: inert server markup retains Electron CSS that Happy DOM drops during client style assignment.
  const container = new DOMParser().parseFromString(markup, 'text/html')
  const header = container.querySelector('header')

  // Assert: Electron excludes every pixel of a no-drag ancestor, including empty space.
  expect(header?.getAttribute('style')).toBe('-webkit-app-region:drag')
  const groups = [...(header?.children ?? [])]
  expect(groups.map((group) => group.getAttribute('style'))).toEqual([
    '-webkit-app-region:no-drag',
    '-webkit-app-region:no-drag',
  ])
  // A growing group would turn the blank drag area back into an interactive rectangle.
  for (const group of groups) {
    expect(group).not.toHaveClass('flex-1')
    expect(group).not.toHaveClass('grow')
  }
  expect(groups[1]).toContainElement(
    header?.querySelector<HTMLElement>('[aria-label="Close LiveEditor"]') ??
      null,
  )
})

/** Makes `prefers-color-scheme: dark` report the given OS appearance. */
function stubOsAppearance(isDark: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('dark') ? isDark : !isDark,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia
}

test('before the workspace is ready the editor follows a dark OS instead of painting light', async () => {
  // Arrange — a workspace that never becomes ready keeps the pre-ready state
  stubOsAppearance(true)

  // Act
  mountEditor('opening')

  // Assert
  expect(document.documentElement.dataset.theme).toBe('dark')
})

test('before the workspace is ready the editor follows a light OS', () => {
  // Arrange
  stubOsAppearance(false)

  // Act
  mountEditor('opening')

  // Assert
  expect(document.documentElement.dataset.theme).toBe('light')
})

test.each([
  { stored: 'system', isDark: true, expected: 'dark' },
  { stored: 'system', isDark: false, expected: 'light' },
  { stored: 'default-dark', isDark: false, expected: 'dark' },
  { stored: 'default-light', isDark: true, expected: 'light' },
  { stored: 'dark', isDark: false, expected: 'dark' },
  { stored: 'cathedral-light', isDark: true, expected: 'cathedral-light' },
  { stored: 'harbor-dark', isDark: false, expected: 'harbor-dark' },
  { stored: 'cathedral-lite', isDark: true, expected: 'dark' },
])(
  'applies stored theme $stored on an OS with dark=$isDark as $expected',
  async ({ stored, isDark, expected }) => {
    // Arrange
    stubOsAppearance(isDark)

    // Act
    mountEditor('ready', false, false, true, stored)
    await screen.findByRole('textbox', { name: 'Write one thing' })

    // Assert
    expect(document.documentElement.dataset.theme).toBe(expected)
  },
)

test('a local-only Mac shows only the save line and no sync line', async () => {
  // Arrange / Act
  mountEditor()
  await screen.findByRole('textbox', { name: 'Write one thing' })

  // Assert
  const status = screen.getByLabelText('Writing status')
  expect(screen.getAllByText('Saved on this Mac')[0]).toBeVisible()
  expect(status.querySelectorAll('p:not([hidden])')).toHaveLength(1)
  expect(screen.queryByText(/Sign in to sync/)).toBeNull()
  expect(screen.queryByText(/completion update/)).toBeNull()
})

test('an ended session says so, and asks for the login only while its button stands beside it', async () => {
  // Arrange
  mountEditor('ready', false, false, true, 'light', {
    state: 'sign-in-to-sync',
    waitingCount: 0,
    lastSyncedAt: null,
    boundEmail: 'owner@example.com',
  })
  await screen.findByRole('textbox', { name: 'Write one thing' })

  const note = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  const status = screen.getByLabelText('Writing status')

  // Act
  act(() => {
    note.setSelectionRange(0, 0)
    document.dispatchEvent(new Event('selectionchange'))
  })

  // Assert
  expect(status).toHaveTextContent(/Your session ended\.$/)
  expect(screen.getByRole('button', { name: /^Finish the line/ })).toBeVisible()

  // Act
  fireEvent.change(note, { target: { value: '' } })
  act(() => void document.dispatchEvent(new Event('selectionchange')))

  // Assert
  expect(status).toHaveTextContent('Your session ended. Sign in to sync.')
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('the footer status line reads results aloud, and stays silent about saving', async () => {
  // Arrange
  const user = userEvent.setup()
  mountEditor()
  const note = await screen.findByRole('textbox', { name: 'Write one thing' })

  // Assert
  const status = screen.getByLabelText('Writing status')
  expect(status).toHaveAttribute('role', 'status')
  expect(status).toHaveAttribute('aria-live', 'off')

  // Act
  fireEvent.change(note, { target: { value: '' } })
  await user.click(note)
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(status).toHaveTextContent('Write a line first.')
  expect(status).toHaveAttribute('aria-live', 'polite')
})

test('an attached Mac that is waiting reports its pending completion updates', async () => {
  // Arrange / Act
  mountEditor('ready', false, false, true, 'light', {
    state: 'waiting',
    waitingCount: 2,
    lastSyncedAt: null,
    boundEmail: 'owner@example.com',
  })
  await screen.findByRole('textbox', { name: 'Write one thing' })

  // Assert
  expect(screen.getByLabelText('Writing status')).toHaveTextContent(
    'Offline. 2 changes wait to sync',
  )
})

// Value: protects=a quiet note while nothing is wrong; fails_when=the line below the note talks about CoreLive Dashboard although every line is there, or blinks at each look; no_claim=how often a look happens.
test.each(['synced', 'syncing', 'waiting'] as const)(
  'an account says nothing below the note while no line waits (%s)',
  async (state) => {
    // Arrange / Act
    mountEditor('ready', false, false, true, 'light', {
      state,
      waitingCount: 0,
      lastSyncedAt: null,
      boundEmail: 'owner@example.com',
    })
    await screen.findByRole('textbox', { name: 'Write one thing' })

    // Assert
    const status = screen.getByLabelText('Writing status')
    expect(status).toHaveTextContent(/^Saved on this Mac$/)
    expect(status.querySelectorAll('p:not([hidden])')).toHaveLength(1)
  },
)

// Value: protects=knowing that lines are not on CoreLive Dashboard yet; fails_when=the count is missing, the words say "Offline" with a connection, or a line that is sent at once moves the words below the note; no_claim=why they wait, which Details says.
test.each(['synced', 'syncing'] as const)(
  'with a connection, lines are counted when they wait for long, and nothing says offline (%s)',
  async (state) => {
    // Arrange
    const user = { boundEmail: 'owner@example.com', lastSyncedAt: null }
    const { host, publish } = mountEditor(
      'ready',
      false,
      false,
      true,
      'light',
      { ...user, state, waitingCount: 2 },
    )
    await screen.findByRole('textbox', { name: 'Write one thing' })
    const status = screen.getByLabelText('Writing status')

    // Assert: most lines are sent within a second
    expect(status).toHaveTextContent(/^Saved on this Mac$/)

    // Assert
    await waitFor(
      () => expect(status).toHaveTextContent('2 changes wait to sync'),
      { timeout: 4_000 },
    )
    expect(status).not.toHaveTextContent(/offline/i)

    // Act
    const snapshot = await host.snapshot()
    if (snapshot.phase !== 'ready') throw new Error('Editor is not ready')
    act(() =>
      publish({
        ...snapshot,
        sync: { ...user, state: 'synced', waitingCount: 0 },
      }),
    )

    // Assert
    expect(status).toHaveTextContent(/^Saved on this Mac$/)
  },
)

// Regression: /ship CodeRabbit review on PR #222 2026-11-03 — migration "historical" placeholder categories were selectable and editable in the editor picker
test('the category picker and Manage categories leave out migration placeholder categories', async () => {
  // Arrange
  mountEditor(
    'ready',
    false,
    false,
    true,
    'light',
    LOCAL_ONLY_SYNC,
    'Old import',
  )
  fireEvent.click(
    await screen.findByRole('combobox', { name: 'Writing category: General' }),
  )

  // Assert (selectable list)
  expect(await screen.findByText('Manage categories…')).toBeVisible()
  expect(screen.queryByText('Old import')).toBeNull()

  // Act
  fireEvent.click(screen.getByText('Manage categories…'))

  // Assert (manage list)
  expect(await screen.findByRole('button', { name: 'General' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Old import' })).toBeNull()
})

// Regression: /ship CodeRabbit review on PR #222 2026-11-03 — a selected migration placeholder was still offered in Manage categories, where every edit is refused
test('a selected migration placeholder names the picker but is left out of Manage categories', async () => {
  // Arrange
  mountEditor(
    'ready',
    false,
    false,
    true,
    'light',
    LOCAL_ONLY_SYNC,
    'Old import',
    true,
  )

  // Act
  fireEvent.click(
    await screen.findByRole('combobox', {
      name: 'Writing category: Old import',
    }),
  )
  fireEvent.click(await screen.findByText('Manage categories…'))

  // Assert
  expect(await screen.findByRole('button', { name: 'General' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Old import' })).toBeNull()
})

// Regression: /ship CodeRabbit review on PR #222 2026-11-03 — Move writing offered a hidden migration placeholder as its destination, so the moved writing vanished from the editor
test('Move writing never offers a migration placeholder as the destination', async () => {
  // Arrange
  mountEditor(
    'ready',
    false,
    true,
    true,
    'light',
    LOCAL_ONLY_SYNC,
    'Old import',
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  fireEvent.click(await screen.findByRole('button', { name: 'Move writing' }))

  // Assert
  const dialog = await screen.findByRole('dialog', { name: 'Move writing' })
  expect(within(dialog).queryByText('Old import')).toBeNull()
  expect(within(dialog).queryByRole('combobox')).toBeNull()
  expect(
    within(dialog).getByText(
      'There is no other category yet. Make one with the menu at the top left, or in Settings ▸ Categories.',
    ),
  ).toBeVisible()
})

// Regression: /ship CodeRabbit review on PR #222 2026-11-03 — Details told an offline Mac to "Connect to manage categories" although categories work offline
test('Details for a waiting Mac points to offline category management instead of asking to connect', async () => {
  // Arrange
  mountEditor('ready', false, false, true, 'light', {
    state: 'waiting',
    waitingCount: 2,
    lastSyncedAt: null,
    boundEmail: 'owner@example.com',
  })
  await screen.findByRole('textbox', { name: 'Write one thing' })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))

  // Assert
  expect(
    await screen.findByText(
      'You are offline. You can write, finish lines and change categories. CoreLive Dashboard gets it all when there is a connection.',
    ),
  ).toBeVisible()
  expect(screen.queryByText(/Connect to manage categories/)).toBeNull()
})

// Value: protects=seeing the file that was just opened; fails_when=Details stays over its note, or closes whenever the window is shown again; no_claim=that main sends the event, which OfflineEditorIPC covers.
test('Details closes for an opened file, and stays when LiveEditor is only shown again', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const field = screen.getByRole('textbox', {
    name: 'Write one thing',
    hidden: true,
  })
  act(() => fixture.show())
  expect(field).not.toBeVisible()

  // Act
  act(() => fixture.openFile())

  // Assert
  expect(field).toBeVisible()
  await waitFor(() => expect(field).toHaveFocus())
})

/** Lets main answer with numbered finished lines, "Task 1" first.
 * @param count - How many there are, asked with each read.
 * @example await showFinishedLines(fixture, () => 51)
 */
async function showFinishedLines(
  fixture: ReturnType<typeof mountEditor>,
  count: () => number,
): Promise<void> {
  const [first] = (await fixture.host.undoHistory(1, 0, 20, '')).completions
  fixture.host.undoHistory = async (_generation, offset, limit) => ({
    total: count(),
    waitingIds: [],
    openedCount: 0,
    completions: Array.from(
      { length: Math.max(0, Math.min(limit, count() - offset)) },
      (_, index) => ({
        ...first!,
        id: `00000000-0000-4000-8000-000000000${String(100 + offset + index)}`,
        title: `Task ${offset + index + 1}`,
      }),
    ),
  })
}

// Value: protects=the list after an Undo of its last row; fails_when=a line is missing or stays although it is gone; no_claim=the counts in main.
test('a list that shows more lines has all of them again after one went away', async () => {
  // Arrange — 51 finished tasks, the last one alone on the second step.
  let total = 51
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await showFinishedLines(fixture, () => total)
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  expect(await screen.findByText('Task 50')).toBeVisible()
  expect(screen.queryByText('Task 51')).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'Show more' }))
  expect(await screen.findByText('Task 51')).toBeVisible()

  // Act — the workspace has one task less.
  total = 50
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  act(() =>
    fixture.publish({
      ...snapshot,
      workspace: {
        ...snapshot.workspace,
        revision: snapshot.workspace.revision + 1,
        eligibleUndoCount: 50,
      },
    }),
  )

  // Assert
  await waitFor(() => expect(screen.queryByText('Task 51')).toBeNull())
  expect(screen.getByText('Task 1')).toBeVisible()
  expect(screen.getByText('Task 50')).toBeVisible()
})

// Value: protects=older lines from somebody who reads on; fails_when=they need a press, or the list asks again without an end; no_claim=how far below the window the end has to be, which was seen in a browser.
test('the next lines come by themselves when the end of the list is near', async () => {
  // Arrange
  const watched: IntersectionObserverCallback[] = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        watched.push(callback)
      }
      observe(): void {}
      disconnect(): void {}
    },
  )
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await showFinishedLines(fixture, () => 120)
  const read = vi.spyOn(fixture.host, 'undoHistory')
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  expect(await screen.findByText('Task 50')).toBeVisible()

  // Act
  const near = [{ isIntersecting: true }] as IntersectionObserverEntry[]
  act(() => watched.at(-1)?.(near, {} as IntersectionObserver))

  // Assert
  expect(await screen.findByText('Task 100')).toBeVisible()
  expect(screen.queryByText('Task 101')).toBeNull()
  expect(read.mock.lastCall).toEqual([1, 0, 100, ''])
  vi.unstubAllGlobals()
})

// Value: protects=the oldest lines of somebody who finished many; fails_when=the list stops at the most rows that main answers at once; no_claim=how long the list takes to draw.
test('Details reaches the oldest of 1,001 lines', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await showFinishedLines(fixture, () => 1001)
  const answer = fixture.host.undoHistory
  fixture.host.undoHistory = async (generation, offset, limit, search) => {
    // The bridge to main refuses a longer list.
    if (limit > 1000) throw new Error('Invalid request')
    return answer(generation, offset, limit, search)
  }
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  for (let shown = 50; shown <= 1000; shown += 50) {
    await screen.findByText(`Task ${shown}`, {}, { timeout: 5000 })
    fireEvent.click(await screen.findByText('Show more'))
  }

  // Assert
  expect(
    await screen.findByText('Task 1001', {}, { timeout: 5000 }),
  ).toBeVisible()
  expect(screen.queryByText('Show more')).toBeNull()
}, 30_000)

// Value: protects=a later move of the same line, by an agent or on CoreLive Dashboard; fails_when=Undo of the move before puts the line back to where it was; no_claim="Change category", which shows where the line is now.
test.each([
  {
    what: 'goes back with Undo',
    now: { categoryId: '00000000-0000-4000-8000-0000000000b2', revision: 2 },
    told: '“How trees grow https://example.com/trees” is in Reading / Books again.',
    sent: ['00000000-0000-4000-8000-0000000000b3'],
  },
  {
    what: 'stays where somebody put it since',
    now: { categoryId: '00000000-0000-4000-8000-0000000000b4', revision: 3 },
    told: '“How trees grow https://example.com/trees” was changed since, so it stays as it is.',
    sent: [],
  },
  {
    what: 'stays when somebody took it away and put it there again',
    now: { categoryId: '00000000-0000-4000-8000-0000000000b2', revision: 4 },
    told: '“How trees grow https://example.com/trees” was changed since, so it stays as it is.',
    sent: [],
  },
])('a line that got another category $what', async ({ now, told, sent }) => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  const completedAt = Date.UTC(2026, 9, 22)
  fixture.host.finishedLine = async () => ({
    completedAt,
    categoryId: '00000000-0000-4000-8000-0000000000b2',
    revision: 2,
  })
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  const message = await moveToWork(user)
  fixture.host.finishedLine = async () => ({ completedAt, ...now })
  const command = vi.fn(fixture.host.command)
  fixture.host.command = command

  // Act
  await user.click(
    within(message.parentElement!.parentElement!).getByRole('button', {
      name: 'Undo',
    }),
  )

  // Assert
  expect(await screen.findByText(told)).toBeVisible()
  expect(
    command.mock.calls.map(([, input]) =>
      input.type === 'moveCompletion' ? input.categoryId : input.type,
    ),
  ).toEqual(sent)
})

// Value: protects=knowing why a line has its old category; fails_when=a refused change says nothing, because there is no dialog any more; no_claim=why main refuses.
test('a category that could not be changed is told below the lists', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  fixture.host.command = async () => ({
    ok: false,
    reason: 'category-unavailable',
  })
  await user.click(await screen.findByRole('button', { name: 'Details' }))

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Change category' }),
  )
  await user.click(await screen.findByRole('option', { name: 'Work' }))

  // Assert
  expect(
    await screen.findByTitle(
      'This category is not on this Mac any more. Choose another one.',
    ),
  ).toBeVisible()
  expect(screen.queryByText(/ moved from /)).toBeNull()
})

// Value: protects=knowing that nothing is wrong with the writing; fails_when=a refusal says the opposite, or stays over the note after its dialog is closed; no_claim=when main refuses.
test.each([
  {
    reason: 'record-unavailable',
    message:
      'This completion is not on this Mac any more. Your writing is still saved.',
  },
  {
    reason: 'category-unavailable',
    message: 'This category is not on this Mac any more. Choose another one.',
  },
])(
  'the refusal $reason is told in its dialog and goes away with it',
  async ({ reason, message }) => {
    // Arrange
    const user = userEvent.setup()
    const fixture = mountEditor()
    await showTwoBooks(fixture)
    await refuseItsCategory(fixture)
    fixture.host.command = async () => ({ ok: false, reason })
    await user.click(await screen.findByRole('button', { name: 'Details' }))
    await user.click(
      await screen.findByRole('button', { name: 'Choose category' }),
    )

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Destination category' }),
      'Work',
    )

    // Act
    await user.click(await screen.findByRole('button', { name: 'Move' }))
    const dialog = screen.getByRole('dialog', { name: 'Choose category' })
    const told = await within(dialog).findByText(message)
    expect(told).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    // Assert
    expect(screen.queryAllByText(message)).toEqual([])
  },
)

// Value: protects=writing that goes only where the writer chose; fails_when=a chosen category is deleted and another one takes its place without a word, or the deleted one is sent; no_claim=how the workspace follows a deleted category.
test('a chosen destination that is deleted meanwhile has to be chosen again', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await refuseItsCategory(fixture)
  const sent = vi.fn(fixture.host.command)
  fixture.host.command = sent
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await user.click(
    await screen.findByRole('button', { name: 'Choose category' }),
  )
  const list = screen.getByRole('combobox', { name: 'Destination category' })
  await user.selectOptions(list, 'Work / Books')
  const snapshot = await fixture.host.snapshot()
  if (snapshot.phase !== 'ready') throw new Error('The editor is not ready')
  const categories = snapshot.workspace.categories.filter(
    ({ id }) => id !== '00000000-0000-4000-8000-0000000000b4',
  )
  act(() =>
    fixture.publish({
      ...snapshot,
      workspace: {
        ...snapshot.workspace,
        revision: snapshot.workspace.revision + 1,
        categories,
      },
    }),
  )

  // Act
  const move = screen.getByRole('button', { name: 'Move' })
  await user.click(move)

  // Assert
  expect(
    screen.getByRole('combobox', { name: 'Destination category' }),
  ).toHaveDisplayValue('Choose a category')
  expect(move).toBeDisabled()
  expect(sent).not.toHaveBeenCalled()
})

// Value: protects=noticing that a window option did not hold; fails_when=the switch goes back without a word, or the message is lost with the closed menu; no_claim=why main refused.
test('"Show on all desktops" that cannot be saved says so beside the switch and in Details', async () => {
  // Arrange
  const user = userEvent.setup()
  const { api } = mountEditor()
  api.spaces.setVisibleOnAllWorkspaces = async () => {
    throw new Error('Could not save the setting')
  }

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Options and help' }),
  )
  await user.click(
    await screen.findByRole('switch', { name: 'Show on all desktops' }),
  )

  // Assert
  expect(
    within(screen.getByRole('dialog')).getByRole('alert'),
  ).toHaveTextContent(
    'Could not change “Show on all desktops”. It stays as it was. Please try again.',
  )
  await user.keyboard('{Escape}')
  await user.click(
    await screen.findByRole('button', {
      name: 'Something needs attention. Open details',
    }),
  )
  expect(
    await screen.findByTitle(
      'Could not change “Show on all desktops”. It stays as it was. Please try again.',
    ),
  ).toBeVisible()
})

test('a refusal goes away with its dialog when a file is opened', async () => {
  // Arrange
  const user = userEvent.setup()
  const fixture = mountEditor()
  await showTwoBooks(fixture)
  await refuseItsCategory(fixture)
  fixture.host.command = async () => ({
    ok: false,
    reason: 'record-unavailable',
  })
  await user.click(await screen.findByRole('button', { name: 'Details' }))
  await user.click(
    await screen.findByRole('button', { name: 'Choose category' }),
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Destination category' }),
    'Work',
  )
  await user.click(await screen.findByRole('button', { name: 'Move' }))
  await screen.findAllByText(/not on this Mac any more/)

  // Act
  act(() => fixture.openFile())

  // Assert
  expect(screen.queryAllByText(/not on this Mac any more/)).toEqual([])
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toHaveFocus()
})

// Value: protects=knowing that the recovery copy is open; fails_when=the message goes away with the recovery screen, or comes back in a later session; no_claim=what main restores.
test('the note says once that the recovery copy is open', async () => {
  // Arrange
  const user = userEvent.setup()
  const { host, publish } = mountEditor()
  await screen.findByRole('textbox', { name: 'Write one thing' })
  const ready = await host.snapshot()
  if (ready.phase !== 'ready') throw new Error('The fixture is open')
  // Main shows the notes before it answers.
  host.recover = async () => {
    publish({ ...ready, generation: 3 })
    return true
  }
  act(() => publish({ phase: 'recovery', generation: 2, canRecover: true }))
  await user.click(
    await screen.findByRole('button', { name: 'Preview recovery copy' }),
  )

  // Act
  await user.click(await screen.findByRole('button', { name: 'Use this copy' }))

  // Assert
  expect(await screen.findByText('Your recovery copy is open.')).toBeVisible()

  // Act
  act(() => publish({ ...ready, generation: 4 }))

  // Assert
  await screen.findByRole('textbox', { name: 'Write one thing' })
  expect(screen.queryByText('Your recovery copy is open.')).toBeNull()
})

// Value: protects=the offer in the real window; fails_when=LiveEditor does not show the line, or the caret leaves the note for it; no_claim=what the line says in each case, which its own test covers.
test('LiveEditor offers the move below the note when it runs outside Applications', async () => {
  // Arrange
  const { host } = mountEditor(
    'ready',
    false,
    false,
    true,
    'light',
    LOCAL_ONLY_SYNC,
    undefined,
    false,
    {
      needsMove: true,
      isMoving: false,
      message: 'CoreLive is not in your Applications folder yet.',
    },
  )
  host.undoHistory = async () => ({
    total: 1,
    completions: [],
    waitingIds: [],
    openedCount: 0,
  })

  // Act / Assert
  expect(
    await screen.findByRole('button', { name: 'Move to Applications' }),
  ).toBeVisible()
  expect(
    screen.getByText('CoreLive is not in your Applications folder yet.'),
  ).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Write one thing' })).toHaveFocus()
})

// Value: protects=a click beside a result of Details; fails_when=the line of the update falls down to the place of the save line, so that Restart or × stands where somebody has just pressed; no_claim=the place on the screen, which the pictures show.
test('the update makes room for a result of Details, and comes back with the save line', async () => {
  // Arrange
  vi.useFakeTimers({ shouldAdvanceTime: true })
  onTestFinished((): void => {
    vi.useRealTimers()
  })
  const { host } = mountEditor(
    'ready',
    false,
    false,
    true,
    'light',
    LOCAL_ONLY_SYNC,
    undefined,
    false,
    undefined,
    {
      version: '0.38.0',
      step: 'ready',
      message: 'CoreLive 0.38.0 Alpha is ready',
      installsAtQuit: true,
    },
  )
  host.export = async () => false
  await screen.findByRole('textbox', { name: 'Write one thing' })
  await act(async () => undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  await act(async () => {
    vi.advanceTimersByTime(5000)
  })
  expect(screen.getByRole('button', { name: 'Restart' })).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Export writing' }))
  const result = await screen.findByRole('button', { name: 'Dismiss message' })

  // Assert
  expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull()

  // Act
  fireEvent.click(result)

  // Assert
  expect(screen.getByRole('button', { name: 'Restart' })).toBeVisible()
})

// Value: protects=an update that reaches everybody, and a Tab key that never leads from the note to a restart; fails_when=turning off "Show save and sync status" hides it, or its buttons come before "Finish the line"; no_claim=the rest of five seconds, see UpdateLine.test.tsx.
test.each([true, false])(
  'an update is offered around the note, with the save status shown: %s',
  async (showStatus) => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true })
    onTestFinished((): void => {
      vi.useRealTimers()
    })
    mountEditor(
      'ready',
      false,
      false,
      showStatus,
      'light',
      LOCAL_ONLY_SYNC,
      undefined,
      false,
      undefined,
      {
        version: '0.38.0',
        step: 'ready',
        message: 'CoreLive 0.38.0 Alpha is ready',
        installsAtQuit: true,
      },
    )
    await screen.findByRole('textbox', { name: 'Write one thing' })
    // The answer of main arrives, and the rest begins.
    await act(async () => undefined)

    // Act
    await act(async () => {
      vi.advanceTimersByTime(5000)
    })

    // Assert
    const restart = screen.getByRole('button', { name: 'Restart' })
    expect(restart).toBeVisible()
    const finish = screen.queryByRole('button', { name: /Finish the line/ })
    expect(finish !== null).toBe(showStatus)
    if (finish)
      expect(
        finish.compareDocumentPosition(restart) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
  },
)

// Value: protects=writing on where one stopped, for example after the move to Applications; fails_when=a restart puts the caret at an end of the note, or into a text that has changed since; no_claim=that the storage of the app lives over a restart, which was tried in the real app.
test('after a restart the caret stands where it was, unless the text has changed', async () => {
  // Arrange
  const first = mountEditor()
  const note = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  const { length } = note.value
  expect(length).toBeGreaterThan(3)
  act(() => note.setSelectionRange(2, 2))
  fireEvent.select(note)
  act(() => first.flush('quit'))
  cleanup()

  // Act
  mountEditor()

  // Assert
  const reopened = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  expect([reopened.selectionStart, reopened.selectionEnd]).toEqual([2, 2])
  cleanup()

  // Act: the note that was kept had another text.
  localStorage.setItem(
    'corelive-caret',
    JSON.stringify({
      noteId: '00000000-0000-4000-8000-0000000000a1',
      textLength: 40,
      start: 2,
      end: 2,
    }),
  )
  mountEditor()

  // Assert
  const changed = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  expect(changed.selectionStart).toBe(length)
  localStorage.clear()
})

// Value: protects=writing on after a look into Details; fails_when=the focus goes to a button, where the next letters are lost and a space opens Details again; no_claim=none beyond protects.
test('"Back to note" leads to the note, and the next letters land there', async () => {
  // Arrange
  const user = userEvent.setup()
  mountEditor()
  const note = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Write one thing',
  })
  const before = note.value
  await user.click(screen.getByRole('button', { name: 'Details' }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Back to note' }))
  await user.keyboard('!')

  // Assert
  expect(note).toHaveFocus()
  expect(note.value).toHaveLength(before.length + 1)
})
