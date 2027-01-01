import { randomUUID } from 'node:crypto'

import { OFFLINE_IPC_ARGUMENT_SCHEMAS } from '@corelive/desktop-contract/offline-editor-api'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { afterEach, expect, test, vi } from 'vitest'

import type { WindowManager } from '../WindowManager'

import { categoryUuid } from './deviceWorkspaceFixture'
import type { OfflineEditorController } from './OfflineEditorController'
import { isTrustedAuthSender, OfflineEditorIPC } from './OfflineEditorIPC'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  clipboard: { writeText: vi.fn() },
  dialog: { showSaveDialog: vi.fn() },
  shell: {
    openExternal: vi.fn(async () => undefined),
    showItemInFolder: vi.fn(),
  },
}))
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

type Handler = (
  event: IpcMainInvokeEvent,
  ...args: unknown[]
) => Promise<unknown>

/** Creates frame-bound Electron test doubles; no actual window or clipboard is touched.
 * @example const fixture = createFixture()
 */
function createFixture() {
  const frame = {
    url: 'corelive-editor://app/index.html',
    origin: 'corelive-editor://app',
  }
  const settingsFrame = {
    url: 'corelive-editor://app/settings.html',
    origin: 'corelive-editor://app',
  }
  const editor = {
    isDestroyed: () => false,
    isFocused: () => true,
    webContents: {
      mainFrame: frame,
      isDestroyed: () => false,
      isLoadingMainFrame: () => false,
      isCrashed: () => false,
      getURL: () => frame.url,
      send: vi.fn(),
    },
  }
  const settings = {
    isDestroyed: () => false,
    webContents: {
      mainFrame: settingsFrame,
      isDestroyed: () => false,
      isLoadingMainFrame: () => false,
      getURL: () => settingsFrame.url,
      send: vi.fn(),
    },
  }
  const event = {
    sender: editor.webContents,
    senderFrame: frame,
  } as unknown as IpcMainInvokeEvent
  const settingsEvent = {
    sender: settings.webContents,
    senderFrame: settingsFrame,
  } as unknown as IpcMainInvokeEvent
  const preferences = {
    revision: 0,
    theme: 'cathedral-light',
    settings: UserSettingsStateSchema.parse({}),
  }
  let snapshot: OfflineEditorSnapshot = {
    phase: 'ready',
    generation: 1,
    sync: {
      state: 'local-only',
      waitingCount: 0,
      lastSyncedAt: null,
      boundEmail: null,
    },
    workspace: {
      ownerId: 'account-a',
      revision: 0,
      selectedCategoryId: categoryUuid(1),
      categories: [],
      preferences,
      draft: {
        revision: 0,
        rows: [{ id: randomUUID(), text: 'PRIVATE DRAFT' }],
      },
      pendingCount: 0,
      blockedCount: 0,
      dailyLines: { categoryId: null, lines: [] },
      recentUndo: [],
      eligibleUndoCount: 0,
      checkpoint: null,
      nextClearAt: null,
      nextUndoAt: null,
      categoryMoves: {},
      binding: null,
      recoveryCopyCount: 0,
      needsALookCount: 0,
      today: {
        day: '2026-10-21',
        timezone: 'UTC',
        total: 0,
        deviceTotal: 0,
        scope: 'device',
        stale: true,
        confirmedAt: null,
        lastAccountTotal: null,
      },
    },
  }
  const controller = {
    getSnapshot: () => snapshot,
    readSnapshot: vi.fn(async () => snapshot),
    canLeaveWithoutRenderer: vi.fn(() => true),
    retrySync: vi.fn(),
    syncDetails: vi.fn(),
    filesFolder: '/Users/writer/Library/Application Support/CoreLive/offline',
    details: vi.fn(async () => ({ total: 0, records: [] })),
    year: vi.fn(async () => ({
      days: [{ day: '2026-12-31', count: 1 }],
      total: 1,
      isArchiveUnreadable: false,
    })),
    yearDay: vi.fn(async () => ({
      total: 0,
      lines: [],
      isArchiveUnreadable: false,
    })),
    command: vi.fn(async () => ({
      ok: true,
      generation: 1,
      revision: 1,
      workspace: null,
    })),
    keepUnsaved: vi.fn(),
    draftNow: vi.fn(async (_generation: number, categoryId: string) => ({
      categoryId,
      draft: { revision: 3, rows: [{ id: categoryUuid(9), text: 'PRIVATE' }] },
    })),
    accountStatus: vi.fn(() => ({ state: 'never-attached' })),
    connect: vi.fn(async () => true),
    signOut: vi.fn(async () => ({ status: 'signed-out' })),
    notNow: vi.fn(async () => ({ status: 'signed-out' })),
    clearAgain: vi.fn(async () => ({ status: 'signed-out' })),
    acknowledgeFirstUpload: vi.fn(),
  }
  const windows = {
    openSettings: vi.fn(),
    getLiveEditorWindow: () => editor as unknown as BrowserWindow,
    getSettingsWindow: () => settings as unknown as BrowserWindow,
    getLoginWindow: () => null,
    showLiveEditor: vi.fn<(onShown?: () => void) => void>(),
    showLoginWindow: vi.fn(),
    hasLoginWindow: () => false,
    closeLoginWindow: vi.fn(),
    setLoginWindowObserver: vi.fn(),
    getDashboardOrigin: () => 'https://corelive.app',
  }
  let online = true
  const signOutDevice = vi.fn(async (run: () => Promise<unknown>) => run())
  const ipc = new OfflineEditorIPC(
    windows as unknown as WindowManager,
    controller as unknown as OfflineEditorController,
    { signOutDevice: signOutDevice as never, isOnline: () => online },
  )
  ipc.register()
  const handler = (channel: string): Handler => {
    const registration = vi
      .mocked(ipcMain.handle)
      .mock.calls.find(([name]) => name === channel)
    if (!registration) throw new Error('Missing test handler')
    return registration[1] as Handler
  }
  /** Asks as a page that stands still, and waits for what would let it go on. */
  const askNow = async (
    from: IpcMainInvokeEvent,
    channel: string,
    ...input: unknown[]
  ): Promise<unknown> => {
    const registration = vi
      .mocked(ipcMain.on)
      .mock.calls.find(([name]) => name === channel)
    if (!registration) throw new Error('Missing test handler')
    return new Promise((resolve) => {
      const listener = registration[1] as (...sent: unknown[]) => void
      listener(
        {
          ...from,
          set returnValue(value: unknown) {
            resolve(value)
          },
        },
        ...input,
      )
    })
  }
  return {
    ipc,
    event,
    settingsEvent,
    frame,
    editor,
    settings,
    controller,
    windows,
    signOutDevice,
    goOffline: (): void => {
      online = false
    },
    preferences,
    handler,
    askNow,
    updateSnapshot: (next: OfflineEditorSnapshot): void => {
      snapshot = next
    },
    changeAccount: (): void => {
      snapshot = { phase: 'opening', generation: 2 }
    },
  }
}

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

test('only the current local main frame can read writing; another window, child frame and foreign origin are rejected', async () => {
  // Arrange
  const { event, settingsEvent, frame, handler } = createFixture()
  const read = handler('offline-editor-snapshot')

  // Act / Assert
  await expect(read(event)).resolves.toMatchObject({
    phase: 'ready',
    generation: 1,
  })
  await expect(read(settingsEvent)).rejects.toThrow('Unauthorized editor')
  await expect(
    read({ ...event, senderFrame: { ...frame } } as IpcMainInvokeEvent),
  ).rejects.toThrow('Unauthorized editor')
  frame.origin = 'https://corelive.app'
  await expect(read(event)).rejects.toThrow('Unauthorized editor')
})

// Value: protects=a page can never choose a path that main reads or writes; fails_when=a file command from the
// window reaches the workspace; no_claim=none beyond protects.
test.each([
  ['fileOpened', { name: 'Plan', text: 'First', unlinkedCategoryIds: [] }],
  ['fileLoaded', { text: 'First' }],
  ['fileSaved', { unlinkedCategoryIds: [] }],
])('the window cannot send %s, which names a file', async (type, extra) => {
  // Arrange
  const { event, handler, controller } = createFixture()

  // Act
  const result = await handler('offline-editor-command')(event, 1, {
    type,
    commandId: randomUUID(),
    categoryId: categoryUuid(1),
    file: {
      path: '/Users/someone/.ssh/config',
      hash: 'a'.repeat(64),
      crlf: false,
      bom: false,
      savedRevision: 0,
    },
    ...extra,
  })

  // Assert
  expect(result).toEqual({ ok: false, reason: 'invalid-command' })
  expect(controller.command).not.toHaveBeenCalled()
})

// Value: protects=private notes, and an editor that can always go on; fails_when=another page gets a note or changes one through the two channels for which a page stands still, or a refused page stands still for good; no_claim=how long a page stands still in use.
test('the two channels for which a page stands still serve only the editor, and answer everybody', async () => {
  // Arrange
  const { askNow, event, settingsEvent, frame, controller } = createFixture()
  const create = {
    type: 'categoryCreate',
    commandId: randomUUID(),
    categoryId: categoryUuid(3),
    name: 'Ideas',
    color: 'rose',
    parentId: null,
  }
  const note = 'offline-editor-draft-now'
  const command = 'offline-editor-command-now'

  // Act / Assert
  expect(await askNow(event, note, 1, categoryUuid(2))).toMatchObject({
    categoryId: categoryUuid(2),
  })
  expect(await askNow(event, command, 1, create)).toMatchObject({ ok: true })
  controller.draftNow.mockClear()
  controller.command.mockClear()
  const childFrame = { ...event, senderFrame: { ...frame } }
  for (const stranger of [settingsEvent, childFrame as IpcMainInvokeEvent]) {
    expect(await askNow(stranger, note, 1, categoryUuid(2))).toBeNull()
    expect(await askNow(stranger, command, 1, create)).toBeNull()
  }
  // Another session, a note without a valid id, and a command without a valid form
  expect(await askNow(event, note, 2, categoryUuid(2))).toBeNull()
  expect(await askNow(event, note, 1, '../device')).toBeNull()
  expect(await askNow(event, command, 1, { type: 'drop' })).toBeNull()
  expect(controller.draftNow).not.toHaveBeenCalled()
  expect(controller.command).not.toHaveBeenCalled()
})

// Value: protects=unsaved letters that only main still has; fails_when=Settings or a page of an earlier session replaces them; no_claim=what main does with the list, see OfflineEditorController.test.ts.
test('only the editor of the current session lists what the disk has not taken', async () => {
  // Arrange
  const { handler, event, settingsEvent, controller } = createFixture()
  const keep = handler('offline-editor-keep-unsaved')

  // Act
  await keep(event, 1, [])

  // Assert
  expect(controller.keepUnsaved).toHaveBeenCalledExactlyOnceWith(1, [])
  await expect(keep(settingsEvent, 1, [])).rejects.toThrow()
  await expect(keep(event, 0, [])).rejects.toThrow()
  await expect(keep(event, 1, [{ type: 'select' }])).rejects.toThrow()
  expect(controller.keepUnsaved).toHaveBeenCalledOnce()
})

// Value: protects=an editor that can be used while the storage gives no answer; fails_when=the page stands still for good; no_claim=what the page does then, see DurableEditorStore.choice.test.ts.
test('a page that stands still goes on after five seconds without an answer', async () => {
  // Arrange
  vi.useFakeTimers()
  const { askNow, event, controller } = createFixture()
  controller.draftNow.mockReturnValueOnce(new Promise(() => undefined))
  const answer = vi.fn()

  // Act
  void askNow(event, 'offline-editor-draft-now', 1, categoryUuid(2)).then(
    answer,
  )
  await vi.advanceTimersByTimeAsync(4_999)
  const before = answer.mock.calls.length
  await vi.advanceTimersByTimeAsync(1)

  // Assert
  expect(before).toBe(0)
  expect(answer).toHaveBeenCalledExactlyOnceWith(null)
})

// Value: protects=Details with more than a hundred finished lines; fails_when=the bridge refuses the list that Details reads as one; no_claim=how long a list of that size takes.
test('the bridge takes a list of a thousand finished lines, and no longer one', () => {
  // Arrange
  const schema = OFFLINE_IPC_ARGUMENT_SCHEMAS['offline-editor-undo-history']

  // Act / Assert
  expect(schema.safeParse([1, 0, 1000, '']).success).toBe(true)
  expect(schema.safeParse([1, 0, 1001, '']).success).toBe(false)
})

test('a late details response from the previous account never crosses the bridge', async () => {
  // Arrange
  const { event, handler, controller, changeAccount } = createFixture()
  let release!: () => void
  controller.details.mockImplementation(
    async () =>
      new Promise((resolve) => {
        release = (): void => resolve({ total: 0, records: [] })
      }),
  )

  // Act
  const response = handler('offline-editor-details')(event, 1, 0, 50)
  changeAccount()
  release()

  // Assert
  await expect(response).rejects.toThrow('Account changed')
})

test.each(['failed', 'account-changed'] as const)(
  'a %s initial snapshot cannot leak old writing or leave later notifications blocked',
  async (outcome) => {
    // Arrange
    const { ipc, event, handler, controller, editor, changeAccount } =
      createFixture()
    const previous = controller.getSnapshot()
    let release!: () => void
    controller.readSnapshot.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      if (outcome === 'failed') throw new Error('Snapshot unavailable')
      return previous
    })

    // Act
    const read = handler('offline-editor-snapshot')(event)
    ipc.publish(previous)
    expect(editor.webContents.send).not.toHaveBeenCalled()
    if (outcome === 'account-changed') changeAccount()
    release()

    // Assert
    await expect(read).rejects.toThrow(
      outcome === 'failed' ? 'Snapshot unavailable' : 'Account changed',
    )
    expect(editor.webContents.send).not.toHaveBeenCalled()
    ipc.publish(controller.getSnapshot())
    expect(editor.webContents.send).toHaveBeenCalledWith(
      'offline-editor-changed',
      controller.getSnapshot(),
    )
  },
)

test('Settings receives only preferences after a patch, never the account draft', async () => {
  // Arrange
  const { settingsEvent, handler } = createFixture()

  // Act
  const result = await handler('settings-window-preferences-patch')(
    settingsEvent,
    1,
    {
      type: 'preferences',
      commandId: randomUUID(),
      expectedRevision: 0,
      patch: { showTodayEmber: true },
    },
  )

  // Assert
  expect(result).toMatchObject({
    ok: true,
    generation: 1,
    preferences: { theme: 'cathedral-light' },
  })
  expect(JSON.stringify(result)).not.toContain('PRIVATE DRAFT')
  expect(result).not.toHaveProperty('workspace')
})

test('the Settings snapshot carries preferences, categories and account status but no draft text', async () => {
  // Arrange
  const { settingsEvent, handler } = createFixture()

  // Act
  const snapshot = await handler('settings-window-snapshot')(settingsEvent)

  // Assert
  expect(snapshot).toMatchObject({
    phase: 'ready',
    generation: 1,
    account: { state: 'never-attached' },
  })
  expect(JSON.stringify(snapshot)).not.toContain('PRIVATE DRAFT')
})

test.each([
  ['the editor window', (f: ReturnType<typeof createFixture>) => f.event],
  [
    'a child frame of Settings',
    (f: ReturnType<typeof createFixture>) =>
      ({
        ...f.settingsEvent,
        senderFrame: { ...f.settings.webContents.mainFrame },
      }) as IpcMainInvokeEvent,
  ],
])('Settings capabilities reject %s', async (_name, pick) => {
  // Arrange
  const fixture = createFixture()

  // Act / Assert
  await expect(
    fixture.handler('settings-window-snapshot')(pick(fixture)),
  ).rejects.toThrow('Unauthorized settings')
})

test.each([
  'corelive-editor://app/index.html',
  'corelive-editor://app/settings.html?x=1',
  'https://corelive.app/settings',
])(
  'the Settings window at %s is not trusted with native capabilities',
  async (url) => {
    // Arrange
    const fixture = createFixture()
    fixture.settings.webContents.mainFrame.url = url

    // Act / Assert
    await expect(
      fixture.handler('settings-window-snapshot')(fixture.settingsEvent),
    ).rejects.toThrow('Unauthorized settings')
  },
)

test('a Settings request for a previous generation is rejected before it reaches the workspace', async () => {
  // Arrange
  const fixture = createFixture()

  // Act / Assert
  await expect(
    fixture.handler('settings-window-category-command')(
      fixture.settingsEvent,
      0,
      {
        type: 'categoryRename',
        commandId: randomUUID(),
        categoryId: categoryUuid(1),
        name: 'x',
      },
    ),
  ).rejects.toThrow('Account changed')
  expect(fixture.controller.command).not.toHaveBeenCalled()
})

// Value: protects=private notes and file names; fails_when=a command from Settings or its snapshot answers with the text of a note or the place of a file; no_claim=none beyond protects.
test('Settings gets neither the text of a note nor the place of a file', async () => {
  // Arrange
  const fixture = createFixture()
  const { workspace } = fixture.controller.getSnapshot() as Extract<
    OfflineEditorSnapshot,
    { phase: 'ready' }
  >
  workspace.categories = [
    {
      id: categoryUuid(1),
      name: 'Plans',
      color: 'blue',
      parentId: null,
      isDefault: true,
      removed: false,
      historical: false,
      notesOnly: true,
      file: {
        path: '/Users/me/PRIVATE PLAN.md',
        hash: 'a'.repeat(64),
        crlf: false,
        bom: false,
        savedRevision: 0,
      },
      fieldRevisions: { name: 0, color: 0, parentLocalId: 0 },
    },
  ]

  // Main answers its own callers with the whole workspace and the draft it wrote.
  fixture.controller.command.mockResolvedValueOnce({
    ok: true,
    generation: 1,
    revision: 1,
    workspace,
    writtenDraft: { categoryId: categoryUuid(1), draft: workspace.draft },
  } as never)

  // Act
  const answers = [
    await fixture.handler('settings-window-snapshot')(fixture.settingsEvent),
    await fixture.handler('settings-window-category-command')(
      fixture.settingsEvent,
      1,
      {
        type: 'categoryRename',
        commandId: randomUUID(),
        categoryId: categoryUuid(1),
        name: 'Reading',
      },
    ),
  ]

  // Assert
  expect(answers).toMatchObject([{ phase: 'ready' }, { ok: true }])
  expect(JSON.stringify(answers)).not.toContain('PRIVATE')
})

test('Settings category commands reach the workspace with the current generation', async () => {
  // Arrange
  const fixture = createFixture()
  const command = {
    type: 'categoryRename',
    commandId: randomUUID(),
    categoryId: categoryUuid(1),
    name: 'Reading',
  }

  // Act
  await fixture.handler('settings-window-category-command')(
    fixture.settingsEvent,
    1,
    command,
  )

  // Assert
  expect(fixture.controller.command).toHaveBeenCalledExactlyOnceWith(1, command)
})

test('opening the dashboard uses the configured server origin and rejects any renderer-supplied address', async () => {
  // Arrange
  const fixture = createFixture()
  const { shell } = await import('electron')
  const open = fixture.handler('settings-window-account-open-dashboard')

  // Act
  await expect(
    open(fixture.settingsEvent, 'https://evil.example'),
  ).rejects.toThrow('IPC validation failed')
  await open(fixture.settingsEvent)

  // Assert
  expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(
    'https://corelive.app/home',
  )
})

test('Settings sign-out and Not now run through the one shared sign-out implementation', async () => {
  // Arrange
  const fixture = createFixture()

  // Act
  await fixture.handler('settings-window-account-sign-out')(
    fixture.settingsEvent,
  )
  await fixture.handler('settings-window-account-not-now')(
    fixture.settingsEvent,
    '00000000-0000-4000-8000-000000000001',
  )

  // Assert
  expect(fixture.signOutDevice).toHaveBeenCalledTimes(2)
  expect(fixture.controller.signOut).toHaveBeenCalledOnce()
  expect(fixture.controller.notNow).toHaveBeenCalledExactlyOnceWith(
    '00000000-0000-4000-8000-000000000001',
  )
})

test('Settings sign-in opens the login window and Connect attaches the pending account', async () => {
  // Arrange
  const fixture = createFixture()

  // Act
  await fixture.handler('settings-window-account-sign-in')(
    fixture.settingsEvent,
  )
  const connected = await fixture.handler('settings-window-account-connect')(
    fixture.settingsEvent,
    '00000000-0000-4000-8000-000000000001',
  )

  // Assert
  expect(fixture.windows.showLoginWindow).toHaveBeenCalledOnce()
  expect(fixture.controller.connect).toHaveBeenCalledExactlyOnceWith(
    '00000000-0000-4000-8000-000000000001',
  )
  expect(connected).toBe(true)
})

test('Settings sign-in offline answers without opening the login window', async () => {
  // Arrange
  const fixture = createFixture()
  fixture.goOffline()

  // Act
  const result = await fixture.handler('settings-window-account-sign-in')(
    fixture.settingsEvent,
  )

  // Assert
  expect(result).toEqual({ status: 'offline' })
  expect(fixture.windows.showLoginWindow).not.toHaveBeenCalled()
})

test('Settings Clear again reruns only the local session end, and the first-upload line is acknowledged once', async () => {
  // Arrange
  const fixture = createFixture()

  // Act
  const cleared = await fixture.handler('settings-window-account-clear-again')(
    fixture.settingsEvent,
  )
  await fixture.handler('settings-window-account-ack-first-upload')(
    fixture.settingsEvent,
  )

  // Assert
  expect(cleared).toEqual({ status: 'signed-out' })
  expect(fixture.controller.clearAgain).toHaveBeenCalledOnce()
  expect(fixture.controller.acknowledgeFirstUpload).toHaveBeenCalledOnce()
})

test('only the login window may send authentication notifications, never Settings', () => {
  // Arrange
  const fixture = createFixture()
  const loginFrame = {
    url: 'https://corelive.app/login-shell',
    origin: 'https://corelive.app',
  }
  const login = {
    isDestroyed: () => false,
    webContents: { mainFrame: loginFrame },
  }
  const windows = {
    ...fixture.windows,
    getLoginWindow: () => login,
  } as unknown as WindowManager
  const loginEvent = {
    sender: login.webContents,
    senderFrame: loginFrame,
  } as unknown as IpcMainInvokeEvent

  // Act / Assert
  expect(isTrustedAuthSender(loginEvent, windows)).toBe(true)
  expect(isTrustedAuthSender(fixture.settingsEvent, windows)).toBe(false)
  expect(isTrustedAuthSender(fixture.event, windows)).toBe(false)
})

test('hide and quit share one flush challenge and reject stale or foreign acknowledgements', async () => {
  // Arrange
  const { ipc, event, settingsEvent, editor, handler } = createFixture()

  // Act
  const first = ipc.flush(1)
  const second = ipc.flush(1)
  const request: unknown = editor.webContents.send.mock.calls[0]?.[1]

  // Assert
  expect(editor.webContents.send).toHaveBeenCalledOnce()
  await expect(
    handler('offline-editor-flush-result')(settingsEvent, request, true, null),
  ).rejects.toThrow('Unauthorized editor')
  await expect(
    handler('offline-editor-flush-result')(
      event,
      { requestId: randomUUID(), generation: 1 },
      true,
      null,
    ),
  ).resolves.toBe(false)
  await expect(
    handler('offline-editor-flush-result')(event, request, false, null),
  ).resolves.toBe(true)
  await expect(first).resolves.toBe(false)
  await expect(second).resolves.toBe(false)
})

test('a missing flush reply cancels an ordinary exit rather than acknowledging lost writing', async () => {
  // Arrange
  vi.useFakeTimers()
  const { ipc } = createFixture()

  // Act
  const flush = ipc.flush(1)
  await vi.advanceTimersByTimeAsync(15000)

  // Assert
  await expect(flush).resolves.toBe(false)
})

test('a timed-out reload sends the release ID of the expired challenge even when a fresh save has started', async () => {
  // Arrange
  vi.useFakeTimers()
  const { ipc, event, editor, handler } = createFixture()
  const send = editor.webContents.send
  const reloading = ipc.flushForReload(1)
  const expiredRequest: unknown = send.mock.calls[0]?.[1]
  await vi.advanceTimersByTimeAsync(15_000)
  const saving = ipc.flush(1)
  const currentRequest: unknown = send.mock.calls[1]?.[1]

  // Act
  const { saved, release } = await reloading
  release()

  // Assert
  expect(saved).toBe(false)
  const releasedId: unknown = send.mock.calls[2]?.[1]
  expect(send).toHaveBeenNthCalledWith(
    3,
    'offline-editor-shown',
    expect.any(String),
  )
  expect(expiredRequest).toMatchObject({ requestId: releasedId })
  expect(currentRequest).not.toMatchObject({ requestId: releasedId })
  await expect(
    handler('offline-editor-flush-result')(event, currentRequest, true, null),
  ).resolves.toBe(true)
  await expect(saving).resolves.toBe(true)
})

test('a reload refused after a shared save leaves an ordinary native hide barrier in place', async () => {
  // Arrange
  const { ipc, event, editor, handler } = createFixture()
  const reloading = ipc.flushForReload(1)
  const hiding = ipc.flush(1)
  const request: unknown = editor.webContents.send.mock.calls[0]?.[1]
  await handler('offline-editor-flush-result')(event, request, true, null)

  // Act
  const { saved, release } = await reloading
  release()

  // Assert
  expect(saved).toBe(true)
  await expect(hiding).resolves.toBe(true)
  expect(editor.webContents.send).toHaveBeenCalledExactlyOnceWith(
    'offline-editor-flush',
    request,
  )
})

// Value: protects=quitting and hiding while Command+S still saves; fails_when=they reuse the request that lets the writer go on typing, or wait for it; no_claim=what the editor does with a request, which DurableEditorStore covers.
test('hiding during a file save stops input at once with a request of its own, and both are answered', async () => {
  // Arrange
  const { ipc, event, editor, handler } = createFixture()
  const send = editor.webContents.send
  const saving = ipc.saveTyped(1, 'file')

  // Act
  const hiding = ipc.flush(1)

  // Assert
  const [fileRequest, hideRequest] = send.mock.calls.map(
    ([, request]: unknown[]) => request,
  )
  expect(fileRequest).toEqual({
    requestId: expect.any(String),
    generation: 1,
    keepsWriting: true,
    waitsForWord: true,
  })
  expect(hideRequest).toEqual({ requestId: expect.any(String), generation: 1 })

  // Act
  await handler('offline-editor-flush-result')(event, hideRequest, true, null)
  await handler('offline-editor-flush-result')(event, fileRequest, false, null)

  // Assert
  expect(await hiding).toBe(true)
  expect(await saving).toEqual({ saved: false, openNoteId: null })
})

// Value: protects=the file of each Command+S; fails_when=a second one shares the answer of the first, although another note is open by then; no_claim=what the page names.
test('each file save gets the note that was open at its own request', async () => {
  // Arrange
  const { ipc, event, editor, handler } = createFixture()
  const first = ipc.saveTyped(1, 'file')
  const second = ipc.saveTyped(1, 'file')
  const [firstRequest, secondRequest] = editor.webContents.send.mock.calls.map(
    ([, request]: unknown[]) => request,
  )
  const answer = handler('offline-editor-flush-result')

  // Act
  await answer(event, secondRequest, true, categoryUuid(2))
  await answer(event, firstRequest, true, categoryUuid(1))

  // Assert
  expect(await first).toEqual({ saved: true, openNoteId: categoryUuid(1) })
  expect(await second).toEqual({ saved: true, openNoteId: categoryUuid(2) })
})

// Value: protects=the next Command+S after the editor was loaded again; fails_when=the save of the old page is waited for; no_claim=none beyond protects.
test('a file save ends when the editor page starts anew', async () => {
  // Arrange
  const { ipc, event, handler } = createFixture()
  const saving = ipc.saveTyped(1, 'file')

  // Act
  await handler('offline-editor-snapshot')(event)

  // Assert
  expect(await saving).toEqual({ saved: false, openNoteId: null })
})

test('a crashed editor permits quitting or updating without waiting for an unreachable flush reply', async () => {
  // Arrange
  vi.useFakeTimers()
  const { ipc, editor } = createFixture()
  vi.spyOn(editor.webContents, 'isCrashed').mockReturnValue(true)

  // Act
  const flush = ipc.flush(1)
  try {
    expect(editor.webContents.send).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    await vi.advanceTimersByTimeAsync(15000)
  }

  // Assert
  await expect(flush).resolves.toBe(true)
})

test('the Sync details read is served to the editor window of the current generation only', async () => {
  // Arrange
  const { handler, controller, event, settingsEvent } = createFixture()
  controller.syncDetails.mockResolvedValue({
    rows: [],
    history: [],
    migrationSummary: null,
    preservedBackups: [],
    dashboardOnlyCount: 0,
    recoveryCopyCount: 0,
  })

  // Act
  const details = await handler('offline-editor-sync-details')(event, 1)

  // Assert
  expect(details).toMatchObject({ rows: [] })
  await expect(
    handler('offline-editor-sync-details')(settingsEvent, 1),
  ).rejects.toThrow()
  await expect(
    handler('offline-editor-sync-details')(event, 0),
  ).rejects.toThrow()
})

test('the editor is told about an opened file, but not a page that is no editor', () => {
  // Arrange
  const { ipc, editor } = createFixture()

  // Act
  ipc.fileOpened()
  vi.spyOn(editor.webContents, 'getURL').mockReturnValue(
    'https://corelive.app/home',
  )
  ipc.fileOpened()

  // Assert
  expect(editor.webContents.send).toHaveBeenCalledExactlyOnceWith(
    'offline-editor-file-opened',
  )
})

// Value: protects=the finished lines of a year leave main only for the editor's own page; fails_when=another
// window or a former session gets them, or a malformed day reaches the storage worker; no_claim=the counts.
test('the finished lines of a year are read by the editor page of the current session only', async () => {
  // Arrange
  const { handler, controller, event, settingsEvent } = createFixture()
  const year = handler('offline-editor-year')
  const day = handler('offline-editor-year-day')
  const query = { lastDay: '2026-12-31', timezone: 'Asia/Tokyo' }

  // Act / Assert
  await expect(year(event, 1, query)).resolves.toMatchObject({ total: 1 })
  await expect(year(settingsEvent, 1, query)).rejects.toThrow()
  await expect(year(event, 0, query)).rejects.toThrow()
  await expect(
    year(event, 1, { ...query, lastDay: 'yesterday' }),
  ).rejects.toThrow()
  await expect(
    day(event, 1, {
      day: '2026-12-31',
      timezone: 'Asia/Tokyo',
      offset: 0,
      limit: 101,
    }),
  ).rejects.toThrow()
  expect(controller.year).toHaveBeenCalledTimes(1)
  expect(controller.yearDay).not.toHaveBeenCalled()
})

// Value: protects=View ▸ Your Year in each state of the window; fails_when=the key cannot close the year in front,
// or a start that was called off opens the year later; no_claim=what the page does with the events, see YourYear.test.tsx.
test('View ▸ Your Year may close the year in front, and opens it in a window that is behind or away', () => {
  // Arrange
  const { ipc, editor, windows } = createFixture()
  const send = editor.webContents.send
  windows.showLiveEditor.mockImplementation((onShown) => {
    ipc.revealed()
    onShown?.()
  })

  // Act
  ipc.openYear()

  // Assert
  expect(windows.showLiveEditor).not.toHaveBeenCalled()
  expect(send.mock.calls).toEqual([['offline-editor-open-year', true]])

  // Act
  send.mockClear()
  vi.spyOn(editor, 'isFocused').mockReturnValue(false)
  ipc.openYear()

  // Assert: the year comes after the note, and may not close.
  expect(send.mock.calls).toEqual([
    ['offline-editor-revealed'],
    ['offline-editor-open-year', false],
  ])
})

// Value: protects=View ▸ Details from the keyboard; fails_when=it opens another view, or its key cannot go back to the note; no_claim=the menu item, see MenuManager.no-main.test.ts.
test('View ▸ Details follows the same rule as the year', () => {
  // Arrange
  const { ipc, editor } = createFixture()

  // Act
  ipc.openDetails()

  // Assert
  expect(editor.webContents.send.mock.calls).toEqual([
    ['offline-editor-open-details', true],
  ])
})

// Value: protects=the choice that somebody made last; fails_when=View ▸ Details right after View ▸ Your Year opens the year in a window that was still loading; no_claim=the loading.
test('of two views that were chosen while the window loads, the last one opens', () => {
  // Arrange: only the first request for a window that loads is answered.
  const { ipc, editor, windows } = createFixture()
  vi.spyOn(editor, 'isFocused').mockReturnValue(false)
  const shown: ((() => void) | undefined)[] = []
  windows.showLiveEditor.mockImplementation((onShown) => {
    shown.push(onShown)
  })

  // Act
  ipc.openYear()
  ipc.openDetails()
  shown[0]?.()

  // Assert
  expect(editor.webContents.send.mock.calls).toEqual([
    ['offline-editor-open-details', false],
  ])
})

test('a start of LiveEditor that was called off does not open the year at the next one', () => {
  // Arrange
  const { ipc, editor, windows } = createFixture()
  vi.spyOn(editor, 'isFocused').mockReturnValue(false)
  windows.showLiveEditor.mockImplementationOnce(() => undefined)

  // Act
  ipc.openYear()
  ipc.revealed()

  // Assert
  expect(editor.webContents.send.mock.calls).toEqual([
    ['offline-editor-revealed'],
  ])
})

// Value: protects=the line that somebody means with Edit ▸ Finish the Line; fails_when=a line is finished while another window is in front; no_claim=what the page does with it.
test('Finish the Line only reaches LiveEditor while it is in front', () => {
  // Arrange
  const { ipc, editor } = createFixture()

  // Act
  ipc.finishLine()
  vi.spyOn(editor, 'isFocused').mockReturnValue(false)
  ipc.finishLine()

  // Assert
  expect(editor.webContents.send.mock.calls).toEqual([
    ['offline-editor-finish-line'],
  ])
})

// Value: protects=opening Settings from the menu of LiveEditor; fails_when=nothing opens, or a page that is not the editor can open windows; no_claim=the Settings window itself.
test('the editor page opens Settings, and no other page can', async () => {
  // Arrange
  const { handler, windows, event, settingsEvent } = createFixture()
  const openSettings = handler('offline-editor-open-settings')

  // Act
  await openSettings(event)

  // Assert
  expect(windows.openSettings).toHaveBeenCalledOnce()
  await expect(openSettings(settingsEvent)).rejects.toThrow()
  expect(windows.openSettings).toHaveBeenCalledOnce()
})

// Value: protects=the way to the help from LiveEditor; fails_when=another address opens, or a page that is not the editor can open the browser; no_claim=the page itself.
test('the editor page opens the documentation, and no other page can', async () => {
  // Arrange
  const { shell } = await import('electron')
  const open = vi.mocked(shell.openExternal)
  open.mockClear()
  const { handler, event, settingsEvent } = createFixture()
  const openDocumentation = handler('offline-editor-open-documentation')

  // Act
  await openDocumentation(event)

  // Assert
  expect(open).toHaveBeenCalledExactlyOnceWith('https://www.corelive.app/help')
  await expect(openDocumentation(settingsEvent)).rejects.toThrow()
  expect(open).toHaveBeenCalledOnce()
})

// Value: protects=reaching files that did not open; fails_when=Finder shows another folder, or a page that is not the editor can open Finder; no_claim=Finder itself.
test('the editor page shows its files in Finder, and no other page can', async () => {
  // Arrange
  const { shell } = await import('electron')
  const { handler, event, settingsEvent } = createFixture()
  const showFiles = handler('offline-editor-show-files')

  // Act
  await showFiles(event)

  // Assert
  expect(shell.showItemInFolder).toHaveBeenCalledExactlyOnceWith(
    '/Users/writer/Library/Application Support/CoreLive/offline',
  )
  await expect(showFiles(settingsEvent)).rejects.toThrow()
  expect(shell.showItemInFolder).toHaveBeenCalledOnce()
})

// Value: protects=letters typed while CoreLive quits; fails_when=opening the app again in that moment opens the note for typing, although nothing saves it any more; no_claim=how long a quit takes.
test('a window that is shown again while CoreLive quits stays closed for typing', () => {
  // Arrange
  const { ipc, controller, editor } = createFixture()
  Object.assign(controller, { isShuttingDown: true })

  // Act
  ipc.shown()

  // Assert
  expect(editor.webContents.send).not.toHaveBeenCalled()

  // Act: the quit was refused.
  Object.assign(controller, { isShuttingDown: false })
  ipc.shown()

  // Assert
  expect(editor.webContents.send).toHaveBeenCalledExactlyOnceWith(
    'offline-editor-shown',
    undefined,
  )
})
