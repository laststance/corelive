import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { app } from 'electron'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { openBehind } from '../behind'
import { ConfigManager } from '../ConfigManager'
import {
  buildDeviceWorkspace,
  categoryUuid,
} from '../offline/deviceWorkspaceFixture'
import type { FlushAnswer } from '../offline/OfflineEditorIPC'
import { workspaceView } from '../offline/workspace-worker-protocol'

import { createAppActions } from './appActions'
import type { EditorRuntime } from './editorActions'
import { runNativeAction, type NativeActionContext } from './nativeActions'
import { registerNativeSetting } from './nativeSettings'
import { parseMcpCall } from './tools'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(),
    getName: () => 'CoreLive',
    getVersion: () => '1.0.0',
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setAboutPanelOptions: vi.fn(),
    showAboutPanel: vi.fn(),
    isActive: vi.fn(() => false),
  },
  ipcMain: { handle: vi.fn() },
  Menu: {},
}))
vi.mock('../behind', () => ({ openBehind: vi.fn() }))
vi.mock('../logger', () => ({ log: { error: vi.fn() } }))

beforeEach(() => {
  // Somebody uses another app, which is no browser.
  vi.mocked(app.isActive).mockReturnValue(false)
  vi.mocked(app.showAboutPanel).mockClear()
  vi.mocked(openBehind).mockReset().mockResolvedValue('opened')
})

test.each([
  [
    'hides',
    true,
    async (closing: ReturnType<typeof runNativeAction>): Promise<void> =>
      expect(closing).resolves.toEqual({ status: 'hidden', window: 'editor' }),
  ],
  [
    'refuses to hide',
    false,
    async (closing: ReturnType<typeof runNativeAction>): Promise<void> =>
      expect(closing).rejects.toMatchObject({
        code: 'flush-failed',
        effect: 'none',
      }),
  ],
] as const)(
  'closing LiveEditor %s without releasing a pending reload input barrier',
  async (_outcome, hidden, expectClose) => {
    // Arrange
    const shown = vi.fn()
    const reload = vi.fn()
    const closeLiveEditor = vi.fn(async () => hidden)
    let acknowledge = (): void => {}
    const flushForReload = vi.fn(async () => ({
      saved: await new Promise<boolean>((resolve) => {
        acknowledge = (): void => resolve(true)
      }),
      release: shown,
    }))
    const window = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        getURL: () => 'corelive-editor://app/index.html',
        reload,
      },
    }
    const context = {
      windows: {
        getLiveEditorWindow: () => window,
        isLiveEditorDialogOpen: () => false,
        closeLiveEditor,
      },
    } as unknown as NativeActionContext
    const runtime = {
      controller: { getSnapshot: () => ({ generation: 1 }) },
      ipc: { flushForReload },
    } as unknown as EditorRuntime

    // Act
    const reloading = runNativeAction(context, runtime, {
      name: 'reload_window',
      args: { window: 'editor' },
    })
    const closing = runNativeAction(context, runtime, {
      name: 'close_window',
      args: { window: 'editor' },
    })

    // Assert
    await expectClose(closing)
    expect(closeLiveEditor).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
    expect(shown).not.toHaveBeenCalled()
    acknowledge()
    await expect(reloading).resolves.toEqual({
      status: 'requested',
      window: 'editor',
    })
    expect(reload).toHaveBeenCalledOnce()
    expect(shown).not.toHaveBeenCalled()
  },
)

// Value: protects=an agent opens the page that the person asked for, and the one of the Help menu; fails_when=a tool opens
// another address, or in front of somebody who writes; no_claim=the page itself.
test.each([
  ['open_exp', 'https://corelive.app/exp'],
  ['open_dashboard', 'https://corelive.app/home'],
  ['open_documentation', 'https://www.corelive.app/help'],
  ['open_project_page', 'https://www.corelive.app/'],
  ['open_issue_tracker', 'https://github.com/laststance/corelive/issues'],
] as const)('%s opens %s behind', async (name, address) => {
  // Arrange
  const context = {
    // The address that the packaged app has. The website leads on to www.
    windows: { getDashboardOrigin: () => 'https://corelive.app' },
  } as unknown as NativeActionContext

  // Act
  const result = await runNativeAction(
    context,
    {} as unknown as EditorRuntime,
    { name, args: {} },
  )

  // Assert
  expect(result).toMatchObject({ status: 'opened', place: 'behind', address })
  expect(openBehind).toHaveBeenCalledExactlyOnceWith(address)
})

// Value: protects=somebody who writes in the browser; fails_when=an agent does not learn that nothing opened, or has no
// address to pass on; no_claim=how CoreLive knows which app is in front, see `behind.test.ts`.
test('an agent gets the address for the person when the browser is in front', async () => {
  // Arrange
  vi.mocked(openBehind).mockResolvedValue('app-in-front')
  const context = {
    windows: { getDashboardOrigin: () => 'https://corelive.app' },
  } as unknown as NativeActionContext

  // Act
  const answer = runNativeAction(context, {} as EditorRuntime, {
    name: 'open_exp',
    args: {},
  })

  // Assert
  await expect(answer).rejects.toMatchObject({
    code: 'app-in-front',
    effect: 'none',
    detail: { address: 'https://corelive.app/exp' },
    nextAction: expect.stringContaining('https://corelive.app/exp'),
  })
})

// Value: protects=the file with the window settings opens behind too; fails_when=it comes up over somebody who writes, or
// the agent names an encoded address in place of the path; no_claim=the app that opens it.
test('open_config_file opens the file behind, and names its path when its app is in front', async () => {
  // Arrange
  const context = {
    config: {
      provideFile: () => '/Users/ada/My Mac/config.json',
    },
  } as unknown as NativeActionContext
  const open = async () =>
    runNativeAction(context, {} as EditorRuntime, {
      name: 'open_config_file',
      args: {},
    })

  // Act
  const opened = await open()
  vi.mocked(openBehind).mockResolvedValue('app-in-front')
  const refused = open()

  // Assert
  expect(openBehind).toHaveBeenCalledWith(
    'file:///Users/ada/My%20Mac/config.json',
  )
  expect(opened).toMatchObject({ status: 'opened', place: 'behind' })
  await expect(refused).rejects.toMatchObject({
    code: 'app-in-front',
    detail: { address: '/Users/ada/My Mac/config.json' },
  })
})

test.each(['reload_window', 'force_reload_window'] as const)(
  '%s leaves LiveEditor editable when the renderer does not acknowledge a save',
  async (name) => {
    // Arrange
    const shown = vi.fn()
    const reload = vi.fn()
    const window = {
      isDestroyed: () => false,
      webContents: {
        isDestroyed: () => false,
        getURL: () => 'corelive-editor://app/index.html',
        reload,
        reloadIgnoringCache: reload,
      },
    }
    const context = {
      windows: { getLiveEditorWindow: () => window },
    } as unknown as NativeActionContext
    const runtime = {
      controller: { getSnapshot: () => ({ generation: 1 }) },
      ipc: { flushForReload: async () => ({ saved: false, release: shown }) },
    } as unknown as EditorRuntime

    // Act
    const reloading = runNativeAction(context, runtime, {
      name,
      args: { window: 'editor' },
    })

    // Assert
    await expect(reloading).rejects.toMatchObject({
      code: 'flush-failed',
      effect: 'none',
    })
    expect(reload).not.toHaveBeenCalled()
    expect(shown).toHaveBeenCalledOnce()
  },
)

test('an MCP reload waits until another session finishes its task addition save retry', async () => {
  // Arrange
  const categoryId = categoryUuid(1)
  const ready = {
    phase: 'ready',
    generation: 1,
    workspace: workspaceView(buildDeviceWorkspace()),
  } as const
  let acknowledge = (): void => {}
  const retrySaving = new Promise<FlushAnswer>((resolve) => {
    acknowledge = (): void => resolve({ saved: true, openNoteId: null })
  })
  const flush = vi
    .fn<() => Promise<FlushAnswer>>()
    .mockResolvedValueOnce({ saved: false, openNoteId: null })
    .mockReturnValueOnce(retrySaving)
  const shown = vi.fn()
  const releaseReload = vi.fn()
  const flushForReload = vi.fn(async () => ({
    saved: false,
    release: releaseReload,
  }))
  const runtime = {
    ipc: { flushOpenNote: flush, flushForReload, shown },
    controller: {
      mcpAccountBinding: () => null,
      getSnapshot: () => ready,
      readSnapshot: async () => ready,
      appendMcpTask: async () => ({
        categoryId,
        categoryPath: 'General',
        rowId: '00000000-0000-4000-8000-000000000009',
        title: 'Stay in this note',
      }),
    },
  } as unknown as EditorRuntime
  const actions = createAppActions({
    runtime,
    profileDirectory: '/unused-corelive-test-profile',
    native: async (call) =>
      runNativeAction({} as NativeActionContext, runtime, call),
    signOutDevice: async (run) => run(),
  })

  // Act
  const adding = actions.call('adding', 'append_unfinished_task', {
    operationId: '00000000-0000-4000-8000-000000000018',
    title: 'Stay in this note',
  })
  await vi.waitFor(() => expect(flush).toHaveBeenCalledTimes(2))
  const reloading = actions.call('reloading', 'reload_window', {})
  await new Promise<void>((resolve) => setImmediate(resolve))

  // Assert
  expect(flushForReload).not.toHaveBeenCalled()
  expect(shown).not.toHaveBeenCalled()
  expect(releaseReload).not.toHaveBeenCalled()
  acknowledge()
  await expect(adding).resolves.toMatchObject({
    isError: false,
    structuredContent: { status: 'saved', title: 'Stay in this note' },
  })
  await expect(reloading).resolves.toMatchObject({
    isError: true,
    structuredContent: { code: 'flush-failed', effect: 'none' },
  })
  expect(shown).toHaveBeenCalledOnce()
  expect(flushForReload).toHaveBeenCalledOnce()
  expect(releaseReload).toHaveBeenCalledOnce()
})

// Value: protects=a refused Dock visibility change reports a possible partial effect;
// fails_when=the MCP route changes a different preference or reports success;
// why_new=Settings tests invoke IPC separately from the MCP caller;
// seam=none; no_claim=the native Settings callback is simulated.
test('a refused Dock visibility change tells the client the setting may already have changed', async () => {
  // Arrange
  const setHidden = vi.fn(async () => false)
  registerNativeSetting('settings:setHideAppIcon', setHidden)

  // Act
  const change = runNativeAction(
    {} as NativeActionContext,
    {} as EditorRuntime,
    {
      name: 'set_dock_icon_hidden',
      args: { enabled: true },
    },
  )

  // Assert
  await expect(change).rejects.toMatchObject({
    code: 'operation-refused',
    effect: 'partial',
  })
  expect(setHidden).toHaveBeenCalledWith(true)
})

test.each([
  [
    'enabling the shortcut sound',
    { name: 'set_shortcut_sound_enabled', args: { enabled: true } },
    'behavior.shortcutOpenSoundEnabled',
    false,
    { enabled: true },
  ],
  [
    'choosing a shortcut sound',
    {
      name: 'set_shortcut_sound',
      args: { selection: 'balanced-deep-thock' },
    },
    'behavior.shortcutOpenSoundSelection',
    'shuffle',
    { selection: 'balanced-deep-thock' },
  ],
] as const)(
  '%s reports a partial change when the new preference cannot be saved',
  async (_label, call, path, previous, shortcutSound) => {
    // Arrange
    const directory = mkdtempSync(join(tmpdir(), 'corelive-mcp-config-'))
    onTestFinished(() => rmSync(directory, { recursive: true }))
    vi.mocked(app.getPath).mockReturnValue(directory)
    const config = new ConfigManager()
    expect(config.set(path, previous)).toBe(true)
    mkdirSync(join(directory, 'config.json.tmp'))
    const context = {
      config,
      windows: {
        getLiveEditorOpacity: () => 1,
        getLiveEditorAlwaysOnTop: () => false,
        getLiveEditorHideOnAppSwitch: () => false,
        getLiveEditorVisibleOnAllWorkspaces: () => false,
        getLiveEditorWindow: () => null,
      },
    } as unknown as NativeActionContext
    const runtime = {
      controller: { getSnapshot: () => ({ phase: 'opening' }) },
    } as unknown as EditorRuntime

    // Act
    const change = runNativeAction(context, runtime, call)

    // Assert
    await expect(change).rejects.toMatchObject({
      code: 'operation-refused',
      effect: 'partial',
    })
    await expect(
      runNativeAction(context, runtime, { name: 'read_settings', args: {} }),
    ).resolves.toMatchObject({ shortcutSound })
    expect(new ConfigManager().get(path)).toBe(previous)
  },
)

// Value: protects=an unavailable update cannot be reported as downloading;
// fails_when=the download action ignores the updater refusal;
// why_new=updater tests exercise its own API without the MCP result;
// seam=none; no_claim=no update server or Electron session participates.
test('a cold menu bar change waits for tray startup while other settings remain available', async () => {
  // Arrange
  let finishTrayStartup = (): void => {}
  const trayStartup = new Promise<void>((resolve) => {
    finishTrayStartup = resolve
  })
  const changeTray = vi.fn((_visible: boolean) => true)
  const persist = vi.fn((_visible: boolean) => true)
  registerNativeSetting(
    'settings:setShowInMenuBar',
    (show) => changeTray(show) && persist(show),
    trayStartup,
  )
  const changeLogin = vi.fn(() => true)
  registerNativeSetting('settings:setStartAtLogin', changeLogin)
  const context = {} as NativeActionContext
  const runtime = {} as EditorRuntime

  // Act
  const change = runNativeAction(context, runtime, {
    name: 'set_menu_bar_visible',
    args: { enabled: false },
  })
  const login = await runNativeAction(context, runtime, {
    name: 'set_start_at_login',
    args: { enabled: true },
  })

  // Assert
  expect(login).toEqual({ status: 'saved' })
  expect(changeLogin).toHaveBeenCalledWith(true)
  expect(changeTray).not.toHaveBeenCalled()
  expect(persist).not.toHaveBeenCalled()
  finishTrayStartup()
  await expect(change).resolves.toEqual({ status: 'saved' })
  expect(changeTray).toHaveBeenCalledExactlyOnceWith(false)
  expect(persist).toHaveBeenCalledExactlyOnceWith(false)
})

test('requesting a download without an available update reports a refusal', async () => {
  // Arrange
  const context = {
    updater: () => ({ startAvailableDownload: () => false }),
  } as unknown as NativeActionContext

  // Act
  const download = runNativeAction(context, {} as EditorRuntime, {
    name: 'download_update',
    args: {},
  })

  // Assert
  await expect(download).rejects.toMatchObject({
    code: 'update-unavailable',
    effect: 'none',
  })
})

test('update status waits for startup while a separate native action stays available', async () => {
  // Arrange
  let ready = (): void => {}
  const startup = new Promise<void>((resolve) => {
    ready = resolve
  })
  const getUpdateStatus = vi.fn(() => ({
    updateAvailable: true,
    updateDownloaded: false,
    downloadProgress: null,
    isChecking: false,
    message: null,
  }))
  const openLiveEditorBehind = vi.fn(() => 'opened')
  const context = {
    windows: { openLiveEditorBehind },
    updater: async () => {
      await startup
      return { getUpdateStatus }
    },
  } as unknown as NativeActionContext
  const runtime = {} as EditorRuntime

  // Act
  const status = runNativeAction(context, runtime, {
    name: 'read_update_status',
    args: {},
  })
  const open = await runNativeAction(context, runtime, {
    name: 'open_live_editor',
    args: {},
  })

  // Assert
  expect(open).toMatchObject({ status: 'opened' })
  expect(openLiveEditorBehind).toHaveBeenCalledOnce()
  expect(getUpdateStatus).not.toHaveBeenCalled()
  ready()
  await expect(status).resolves.toEqual({
    version: '1.0.0',
    updateAvailable: true,
    updateDownloaded: false,
    downloadProgress: null,
    isChecking: false,
    message: null,
  })
})

test('an updater still starting after fifteen seconds refuses to download even if it later becomes available', async () => {
  // Arrange
  vi.useFakeTimers()
  onTestFinished((): void => {
    vi.useRealTimers()
  })
  let ready = (): void => {}
  const startup = new Promise<void>((resolve) => {
    ready = resolve
  })
  const startAvailableDownload = vi.fn(() => true)
  const context = {
    updater: async () => {
      await startup
      return { startAvailableDownload }
    },
    needsMove: () => false,
  } as unknown as NativeActionContext

  // Act
  const download = runNativeAction(context, {} as EditorRuntime, {
    name: 'download_update',
    args: {},
  })
  const refused = expect(download).rejects.toMatchObject({
    code: 'updater-unavailable',
    effect: 'none',
  })
  await vi.advanceTimersByTimeAsync(15_000)
  await refused
  ready()
  await vi.advanceTimersByTimeAsync(0)

  // Assert
  expect(startAvailableDownload).not.toHaveBeenCalled()
})

test.each([
  [
    'disabling the editor on all Spaces',
    'set_editor_on_all_spaces',
    'setLiveEditorVisibleOnAllWorkspaces',
  ],
  [
    'unpinning the editor',
    'set_editor_always_on_top',
    'setLiveEditorAlwaysOnTop',
  ],
] as const)(
  '%s reports partial effect when the panel updates and config saving fails',
  async (_label, name, method) => {
    // Arrange
    const changeWindow = vi.fn(() => ({
      enabled: false,
      persisted: false,
      applied: true,
    }))
    const context = {
      windows: { [method]: changeWindow },
    } as unknown as NativeActionContext

    // Act
    const change = runNativeAction(context, {} as EditorRuntime, {
      name,
      args: { enabled: false },
    })

    // Assert
    await expect(change).rejects.toMatchObject({
      code: 'operation-refused',
      effect: 'partial',
    })
    expect(changeWindow).toHaveBeenCalledWith(false)
  },
)

// Value: protects=an agent learns whether hiding on an app switch was really saved; fails_when=a failed write is
// reported as saved, or the choice does not reach the window manager; no_claim=the hiding itself.
test('an agent turning on hiding on an app switch is told when the choice was not saved', async () => {
  // Arrange
  const setHide = vi
    .fn()
    .mockReturnValueOnce({ enabled: true, persisted: true })
    .mockReturnValueOnce({ enabled: true, persisted: false })
  const context = {
    windows: { setLiveEditorHideOnAppSwitch: setHide },
  } as unknown as NativeActionContext
  const turnOn = async () =>
    runNativeAction(context, {} as EditorRuntime, {
      name: 'set_editor_hide_on_app_switch',
      args: { enabled: true },
    })

  // Act
  const saved = await turnOn()
  const failed = turnOn()

  // Assert
  expect(saved).toEqual({ status: 'saved' })
  await expect(failed).rejects.toMatchObject({ effect: 'unknown' })
  expect(setHide).toHaveBeenNthCalledWith(1, true)
})

// Value: protects=somebody who writes while an agent opens a window, and the person who looks for it; fails_when=the tool
// takes the way of the menu, or says that the window is in front; no_claim=the order of the windows, see
// `WindowManager.opened-by-agent.test.ts`.
test.each([
  [
    'LiveEditor',
    'open_live_editor',
    'openLiveEditorBehind',
    'with its shortcut',
  ],
  [
    'Settings',
    'open_settings',
    'openSettingsBehind',
    'with CoreLive ▸ Settings...',
  ],
] as const)(
  'an agent that opens %s learns that it is behind, and what to tell the user',
  async (label, name, method, way) => {
    // Arrange
    const openWindow = vi
      .fn()
      .mockReturnValueOnce('opening')
      .mockReturnValueOnce('opened')
      .mockReturnValueOnce('already-open')
    const context = {
      windows: { [method]: openWindow },
    } as unknown as NativeActionContext
    const open = async () =>
      runNativeAction(context, {} as EditorRuntime, { name, args: {} })

    // Act
    const answers = [await open(), await open(), await open()]

    // Assert
    expect(answers).toEqual([
      {
        status: 'opening',
        place: 'behind',
        nextAction: `The user kept the keyboard, and ${label} opens in a moment behind the window in front. Tell the user to click it, or to open it ${way}.`,
      },
      {
        status: 'opened',
        place: 'behind',
        nextAction: `The user kept the keyboard, and ${label} is open behind the window in front. Tell the user to click it, or to open it ${way}.`,
      },
      {
        status: 'already-open',
        nextAction: `The user has ${label} open, or opens it right now. It stays where it is.`,
      },
    ])
  },
)

test('saving opacity with no editor window reports a saved preference only', async () => {
  // Arrange
  const context = {
    windows: {
      setLiveEditorOpacity: () => ({
        opacity: 0.3,
        persisted: true,
        applied: false,
      }),
    },
  } as unknown as NativeActionContext

  // Act
  const change = runNativeAction(
    context,
    {} as EditorRuntime,
    parseMcpCall('set_editor_opacity', { opacity: 0.3 }),
  )

  // Assert
  await expect(change).resolves.toEqual({
    status: 'saved',
    opacity: 0.3,
    applied: false,
  })
})

test('MCP rejects window opacity lower than 0.3', () => {
  // Arrange
  const input = { opacity: 0.1 }

  // Act + Assert
  expect(() => parseMcpCall('set_editor_opacity', input)).toThrow(
    expect.objectContaining({ code: 'invalid-input', effect: 'none' }),
  )
})

test.each([
  [
    'changing editor opacity',
    { name: 'set_editor_opacity', args: { opacity: 0.9 } },
    'setLiveEditorOpacity',
  ],
  [
    'resetting the Settings window size',
    { name: 'reset_settings_window_size', args: {} },
    'resetSettingsPopoverSize',
  ],
] as const)(
  '%s reports a partial change when the window updates but the preference cannot be saved',
  async (_label, call, method) => {
    // Arrange
    const context = {
      windows: {
        [method]: () => ({ opacity: 0.9, persisted: false, applied: true }),
      },
    } as unknown as NativeActionContext

    // Act
    const change = runNativeAction(context, {} as EditorRuntime, call)

    // Assert
    await expect(change).rejects.toMatchObject({
      code: 'operation-refused',
      effect: 'partial',
    })
  },
)

test('open_about shows the non-modal About panel, not the blocking menu dialog', async () => {
  // Arrange
  const showAboutDialog = vi.fn()
  const stopFloatingWhileHidden = vi.fn()
  const context = {
    menu: () => ({ showAboutDialog }),
    windows: { stopFloatingWhileHidden },
  } as unknown as NativeActionContext

  // Act
  const opened = runNativeAction(
    context,
    {} as EditorRuntime,
    parseMcpCall('open_about', {}),
  )

  // Assert — a parentless message box runs a nested modal loop on macOS and
  // freezes bridge replies until dismissed; the About panel stays responsive.
  await expect(opened).resolves.toMatchObject({
    status: 'opened',
    place: 'behind',
  })
  expect(app.showAboutPanel).toHaveBeenCalledOnce()
  expect(showAboutDialog).not.toHaveBeenCalled()
  // The panel brings a hidden CoreLive back, and a LiveEditor that floats would stand over the app in front.
  expect(stopFloatingWhileHidden).toHaveBeenCalledBefore(
    vi.mocked(app.showAboutPanel),
  )
})

// Value: protects=somebody who comes back to LiveEditor to write; fails_when=a dialog of an agent waits there for the first
// letters, or hangs on a window that is not on the screen; no_claim=the list itself.
test('show_keyboard_shortcuts hangs its dialog on Settings once that is on the screen, never on LiveEditor', async () => {
  // Arrange — Settings still loads, and LiveEditor is open.
  const showKeyboardShortcuts = vi.fn()
  const settingsWindow = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
  })
  const context = {
    menu: () => ({ showKeyboardShortcuts }),
    windows: {
      getLiveEditorWindow: () => ({
        isDestroyed: () => false,
        isVisible: () => true,
      }),
      getSettingsWindow: () => settingsWindow,
      openSettingsBehind: () => 'opening',
    },
  } as unknown as NativeActionContext

  // Act
  const opened = runNativeAction(
    context,
    {} as EditorRuntime,
    parseMcpCall('show_keyboard_shortcuts', {}),
  )
  await Promise.resolve()
  const shownTooEarly = showKeyboardShortcuts.mock.calls.length
  settingsWindow.emit('ready-to-show')

  // Assert
  await expect(opened).resolves.toMatchObject({
    status: 'opened',
    place: 'behind',
  })
  expect(shownTooEarly).toBe(0)
  expect(showKeyboardShortcuts).toHaveBeenCalledWith(settingsWindow)
})

// Value: protects=somebody who writes in CoreLive; fails_when=About, the list of shortcuts or the developer tools take the
// keyboard, which macOS always gives them there; no_claim=what stands in them.
test.each([
  [
    'open_about',
    {},
    'Ask the user to choose CoreLive ▸ About CoreLive in the menu bar.',
  ],
  [
    'show_keyboard_shortcuts',
    {},
    'Ask the user to choose Help ▸ Keyboard Shortcuts in the menu bar.',
  ],
  // The app that people download has no menu item for them.
  [
    'toggle_developer_tools',
    { window: 'editor' },
    'Use this tool again while the user is in another app.',
  ],
] as const)(
  '%s opens nothing while CoreLive is in front, and says what to do',
  async (name, args, nextAction) => {
    // Arrange
    vi.mocked(app.isActive).mockReturnValue(true)
    const open = vi.fn()
    const context = {
      menu: () => ({ showKeyboardShortcuts: open }),
      windows: {
        openSettingsBehind: open,
        getLiveEditorWindow: () => ({
          isDestroyed: () => false,
          webContents: {
            isDestroyed: () => false,
            isDevToolsOpened: () => false,
            getURL: () => 'corelive-editor://app/index.html',
            toggleDevTools: open,
          },
        }),
      },
    } as unknown as NativeActionContext

    // Act
    const answer = runNativeAction(
      context,
      {} as EditorRuntime,
      parseMcpCall(name, args),
    )

    // Assert
    await expect(answer).rejects.toMatchObject({
      code: 'keyboard-in-use',
      effect: 'none',
      nextAction,
    })
    expect(open).not.toHaveBeenCalled()
    expect(app.showAboutPanel).not.toHaveBeenCalled()
  },
)

// Value: protects=an agent can put the developer tools away again; fails_when=the rule for opening them also stops closing them; no_claim=the tools themselves.
test('the developer tools close while CoreLive is in front', async () => {
  // Arrange
  vi.mocked(app.isActive).mockReturnValue(true)
  const toggleDevTools = vi.fn()
  const context = {
    windows: {
      getLiveEditorWindow: () => ({
        isDestroyed: () => false,
        webContents: {
          isDestroyed: () => false,
          isDevToolsOpened: () => true,
          getURL: () => 'corelive-editor://app/index.html',
          toggleDevTools,
        },
      }),
    },
  } as unknown as NativeActionContext

  // Act
  await runNativeAction(
    context,
    {} as EditorRuntime,
    parseMcpCall('toggle_developer_tools', { window: 'editor' }),
  )

  // Assert
  expect(toggleDevTools).toHaveBeenCalledOnce()
})

// Value: protects=an agent that hides LiveEditor while a dialog is open; fails_when=it is told that writing is not saved, which no retry can change; no_claim=the dialog itself.
test('hiding LiveEditor with an open dialog names the dialog', async () => {
  // Arrange
  const context = {
    windows: {
      isLiveEditorDialogOpen: () => true,
      hideLiveEditor: async () => false,
    },
  } as unknown as NativeActionContext

  // Act
  const hide = runNativeAction(context, {} as EditorRuntime, {
    name: 'hide_live_editor',
    args: {},
  })

  // Assert
  await expect(hide).rejects.toMatchObject({ code: 'operation-refused' })
})

test('closing the LiveEditor window with an open dialog names the dialog too', async () => {
  // Arrange
  const closeLiveEditor = vi.fn(async () => false)
  const context = {
    windows: {
      isLiveEditorDialogOpen: () => true,
      closeLiveEditor,
      getLiveEditorWindow: () => ({
        isDestroyed: () => false,
        webContents: {
          isDestroyed: () => false,
          getURL: () => 'corelive-editor://app/index.html',
        },
      }),
    },
  } as unknown as NativeActionContext

  // Act
  const close = runNativeAction(context, {} as EditorRuntime, {
    name: 'close_window',
    args: { window: 'editor' },
  })

  // Assert
  await expect(close).rejects.toMatchObject({ code: 'operation-refused' })
  expect(closeLiveEditor).not.toHaveBeenCalled()
})

// Value: protects=an agent whose CoreLive runs from the DMG; fails_when=it is told to wait or to try again, which never helps; no_claim=that main refuses, which its handlers decide.
test.each([
  [
    'an update check',
    { name: 'check_for_updates', args: {} },
    'updater-unavailable',
    'CoreLive updates itself only in the Applications folder. Ask the user to press Move to Applications in its Settings.',
  ],
  [
    'Start at Login',
    { name: 'set_start_at_login', args: { enabled: true } },
    'operation-refused',
    'CoreLive starts at login only from the Applications folder. Ask the user to press Move to Applications in its Settings.',
  ],
] as const)(
  'an agent that asks for %s outside Applications learns about the move',
  async (_label, call, code, nextAction) => {
    // Arrange
    registerNativeSetting('settings:setStartAtLogin', () => false)
    const context = {
      updater: () => null,
      needsMove: () => true,
    } as unknown as NativeActionContext

    // Act
    const answer = runNativeAction(context, {} as EditorRuntime, call)

    // Assert
    await expect(answer).rejects.toMatchObject({ code, nextAction })
  },
)
