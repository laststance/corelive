// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import type {
  NoteFile,
  OfflineEditorSnapshot,
  OfflineSyncStatus,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { DurableEditorStore } from './editor/DurableEditorStore'
import { NativeEditor } from './NativeEditor'

const stores: DurableEditorStore[] = []
afterEach(() => {
  cleanup()
  for (const store of stores.splice(0)) store.disconnect()
  vi.useRealTimers()
})

/** Supplies only synthetic preload values; these checks cover the keep-mode wiring, not IPC or disk persistence.
 * @example const fixture = mountEditor()
 */
function mountEditor(
  clearOnComplete: boolean,
  savedText: string,
  needsALookCount = 0,
  notesOnly = false,
  file: NoteFile | null = null,
  draftRevision = 0,
) {
  const syncStatus: OfflineSyncStatus = {
    state: 'local-only',
    waitingCount: 0,
    lastSyncedAt: null,
    boundEmail: null,
  }
  const shown = new Set<() => void>()
  const snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 1,
    sync: syncStatus,
    workspace: {
      ownerId: 'synthetic-focus-account',
      revision: 0,
      selectedCategoryId: '00000000-0000-4000-8000-0000000000a1',
      categories: [
        {
          id: '00000000-0000-4000-8000-0000000000a1',
          name: 'General',
          color: 'blue',
          parentId: null,
          isDefault: true,
          removed: false,
          historical: false,
          notesOnly,
          file,
          fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
        },
      ],
      preferences: {
        revision: 0,
        theme: 'light',
        settings: UserSettingsStateSchema.parse({
          liveEditorShowStatusBar: true,
          liveEditorClearOnComplete: clearOnComplete,
        }),
      },
      draft: {
        revision: draftRevision,
        rows: [{ id: '00000000-0000-4000-8000-000000000001', text: savedText }],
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
      needsALookCount,
    },
  }
  const host: OfflineEditorAPI = {
    version: 1,
    snapshot: async () => snapshot,
    draft: async () => ({
      categoryId: '00000000-0000-4000-8000-0000000000a1',
      draft: snapshot.workspace.draft,
    }),
    draftNow: () => null,
    command: async () => ({ ok: false, reason: 'unused-in-focus-test' }),
    commandNow: () => null,
    keepUnsaved: async () => undefined,
    retry: async () => undefined,
    details: async () => ({ total: 0, records: [] }),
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
    subscribe: () => () => undefined,
    onFlush: () => () => undefined,
    replyFlush: async () => true,
    onFileOpened: () => () => undefined,
    onRevealed: () => () => undefined,
    onOpenYear: () => () => undefined,
    onOpenDetails: () => () => undefined,
    onFinishLine: () => () => undefined,
    onShown: (listener) => {
      shown.add(listener)
      return () => shown.delete(listener)
    },
  }
  const api: LiveEditorAPI = {
    workspace: host,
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
    store,
    show: (): void => {
      for (const listener of shown) listener()
    },
  }
}

test('the desktop editor strikes finished titles when Clear finished lines is off', async () => {
  // Arrange / Act
  mountEditor(false, '- [x] 10月の請求書の提出')

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('textbox', { name: 'Write one thing' }),
    ).toHaveValue('- [x] 10月の請求書の提出'),
  )
  const title = document.querySelector('[data-finished-title]')
  expect(title?.textContent).toBe('10月の請求書の提出')
})

test.each([
  ['holds the note', 1, 'Saved on this Mac and in Plan.md'],
  ['is behind the note', 0, 'Saved on this Mac. ⌘S writes Plan.md'],
])(
  'the status line says that the file %s',
  async (_label, savedRevision, line) => {
    // Arrange / Act — the note is at revision 1.
    mountEditor(
      true,
      'Text',
      0,
      true,
      {
        path: '/Users/someone/Documents/Plan.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
        savedRevision,
      },
      1,
    )

    // Assert
    expect(await screen.findByText(line)).toBeVisible()
  },
)

// Value: protects=notes show their Markdown and task lists stay plain; fails_when=the layer appears in a task
// category or is missing for notes; no_claim=its position over the field, which the browser check covers.
test.each([
  ['shows Markdown with style', true, ['# Plan', '**today**']],
  ['of tasks stays plain', false, []],
])('a category %s', async (_label, notesOnly, expected) => {
  // Arrange / Act
  mountEditor(true, '# Plan\nCall Ann **today**', 0, notesOnly)
  await waitFor(() =>
    expect(
      screen.getByRole('textbox', { name: 'Write one thing' }),
    ).toHaveValue('# Plan\nCall Ann **today**'),
  )

  // Assert
  expect(
    [...document.querySelectorAll('[data-markdown]')].map(
      (part) => part.textContent,
    ),
  ).toEqual(expected)
})

test('a category for notes says what Command+Enter does there', async () => {
  // Arrange / Act
  mountEditor(true, '', 0, true)

  // Assert
  expect(
    await screen.findByPlaceholderText(
      /^Write freely\. (⌘ return|Ctrl Enter) starts a new line\.$/,
    ),
  ).toBeVisible()
})

test('the desktop editor draws no strikes when Clear finished lines is on', async () => {
  // Arrange / Act
  mountEditor(true, '- [x] 10月の請求書の提出')

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('textbox', { name: 'Write one thing' }),
    ).toHaveValue('- [x] 10月の請求書の提出'),
  )
  expect(document.querySelector('[data-finished-line-strikes]')).toBeNull()
})

test('the editor window renders no conflict or refusal copy even when the dashboard declined this Mac values', async () => {
  // Arrange / Act
  mountEditor(false, 'A calm line', 3)

  // Assert
  await waitFor(() =>
    expect(
      screen.getByRole('textbox', { name: 'Write one thing' }),
    ).toHaveValue('A calm line'),
  )
  expect(
    screen.queryByText(/conflict|needs a look|not applied|name already used/i),
  ).toBeNull()
})
