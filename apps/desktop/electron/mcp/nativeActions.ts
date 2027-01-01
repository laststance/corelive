import { once } from 'node:events'
import { pathToFileURL } from 'node:url'

import {
  DEFAULT_SHORTCUT_OPEN_SOUND_SELECTION,
  DOCUMENTATION_URL,
  SHORTCUT_OPEN_SOUND_CUES,
  isShortcutOpenSoundSelection,
} from '@corelive/desktop-contract/constants'
import {
  RELEASE_STAGE_NOTE,
  withStage,
} from '@corelive/desktop-contract/release-stage'
import { app, Menu } from 'electron'
import type { BrowserWindow } from 'electron'

import type { AutoUpdater } from '../AutoUpdater'
import { openBehind } from '../behind'
import type { ConfigManager } from '../ConfigManager'
import { WEBSITE_URL } from '../constants'
import type { MenuManager } from '../MenuManager'
import {
  isLocalEditorDocument,
  isLocalSettingsDocument,
} from '../offline/localEditorOrigin'
import { ShortcutOpenSoundPlayer } from '../ShortcutOpenSoundPlayer'
import type { WindowManager } from '../WindowManager'

import type { EditorRuntime } from './editorActions'
import { applyNativeSetting } from './nativeSettings'
import { OWNER_START_TIMEOUT_MS } from './protocol'
import { McpActionError, windowAnswer } from './result'
import { dispatchMcpAction, type McpActions, type McpCall } from './tools'

export interface NativeActionContext {
  windows: WindowManager
  config: ConfigManager
  menu: () => MenuManager | null
  updater: () => AutoUpdater | null | Promise<AutoUpdater | null>
  prepareQuit: () => Promise<boolean>
  /** The app runs from the DMG or from Downloads, where some actions cannot work. */
  needsMove: () => boolean
}
const sound = new ShortcutOpenSoundPlayer()

type CoreLiveWindow = 'editor' | 'settings'
type WindowRole = Extract<McpCall, { args: { window: CoreLiveWindow } }>['name']

/** Refuses to put LiveEditor away while a dialog waits there; hiding it would answer the dialog.
 * @example requireNoDialog(deps)
 */
function requireNoDialog(deps: NativeActionContext): void {
  if (deps.windows.isLiveEditorDialogOpen())
    throw new McpActionError(
      'operation-refused',
      'A dialog is open in LiveEditor. Hiding would answer it; ask the user to close it first.',
    )
}

/**
 * Refuses what macOS can show only with the keyboard, while somebody may be writing in CoreLive.
 * Behind another app, macOS leaves these windows behind by itself.
 * @param nextAction - What the agent can do in place of it.
 * @example requireKeyboardElsewhere('Ask the user to choose Help ▸ Keyboard Shortcuts in the menu bar.')
 */
function requireKeyboardElsewhere(nextAction: string): void {
  if (app.isActive()) throw new McpActionError('keyboard-in-use', nextAction)
}

/** Applies an Electron menu role to one CoreLive document after checking its origin.
 * @example runWindowRole(deps, 'copy_selection', 'editor')
 */
async function runWindowRole(
  deps: NativeActionContext,
  role: WindowRole,
  target: CoreLiveWindow,
) {
  const win =
    target === 'editor'
      ? deps.windows.getLiveEditorWindow()
      : deps.windows.getSettingsWindow()
  if (
    !win ||
    win.isDestroyed() ||
    win.webContents.isDestroyed() ||
    !(target === 'editor' ? isLocalEditorDocument : isLocalSettingsDocument)(
      win.webContents.getURL(),
    )
  )
    throw new McpActionError(
      'window-unavailable',
      'Open the requested CoreLive window first.',
    )
  if (target === 'editor' && role === 'close_window') {
    requireNoDialog(deps)
    if (!(await deps.windows.closeLiveEditor()))
      throw new McpActionError(
        'flush-failed',
        'Save pending LiveEditor writing first.',
      )
    return { status: 'hidden', window: target }
  }
  const contents = win.webContents
  const roles: Record<WindowRole, () => void> = {
    undo_edit: () => contents.undo(),
    redo_edit: () => contents.redo(),
    copy_selection: () => contents.copy(),
    cut_selection: () => contents.cut(),
    paste_text: () => contents.paste(),
    select_all: () => contents.selectAll(),
    reload_window: () => contents.reload(),
    force_reload_window: () => contents.reloadIgnoringCache(),
    toggle_developer_tools: () => {
      if (!contents.isDevToolsOpened())
        requireKeyboardElsewhere(
          'Use this tool again while the user is in another app.',
        )
      contents.toggleDevTools()
    },
    reset_zoom: () => contents.setZoomLevel(0),
    zoom_in: () => contents.setZoomLevel(contents.getZoomLevel() + 1),
    zoom_out: () => contents.setZoomLevel(contents.getZoomLevel() - 1),
    toggle_fullscreen: () => win.setFullScreen(!win.isFullScreen()),
    minimize_window: () => win.minimize(),
    close_window: () => win.close(),
  }
  roles[role]()
  return { status: 'requested', window: target }
}

/** Protects current typing before a menu operation replaces or closes the live document.
 * @example await applyWindowRole(context, runtime, 'reload_window', 'editor')
 */
async function applyWindowRole(
  deps: NativeActionContext,
  runtime: EditorRuntime,
  role: WindowRole,
  window: CoreLiveWindow,
) {
  // WindowManager owns the close handshake and releases input on the next reveal.
  const reloadsEditor =
    window === 'editor' &&
    (role === 'reload_window' || role === 'force_reload_window')
  if (!reloadsEditor) return runWindowRole(deps, role, window)
  const { saved, release } = await runtime.ipc.flushForReload(
    runtime.controller.getSnapshot().generation,
  )
  try {
    if (!saved)
      throw new McpActionError(
        'flush-failed',
        'Save pending LiveEditor writing first.',
      )
    return await runWindowRole(deps, role, window)
  } catch (error) {
    // A reload that could not start leaves the existing renderer in place.
    release()
    throw error
  }
}

/** Uses the same settings, windows, menu, sign-out and update implementations as the Mac app.
 * @example const result = await runNativeAction(deps,runtime,call)
 */
export async function runNativeAction(
  deps: NativeActionContext,
  runtime: EditorRuntime,
  call: McpCall,
): Promise<Record<string, unknown> | undefined> {
  const { windows, config } = deps
  const { controller } = runtime
  const saved = (
    ok: boolean,
    effect: 'none' | 'unknown' | 'partial' = 'none',
  ) => {
    if (!ok)
      throw new McpActionError(
        'operation-refused',
        'Inspect the current CoreLive setting or status.',
        effect,
      )
    return { status: 'saved' }
  }
  const updater = async () => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<null>((resolve) => {
      timeout = setTimeout(() => resolve(null), OWNER_START_TIMEOUT_MS)
    })
    try {
      const instance = await Promise.race([deps.updater(), deadline])
      if (!instance)
        throw new McpActionError(
          'updater-unavailable',
          deps.needsMove()
            ? 'CoreLive updates itself only in the Applications folder. Ask the user to press Move to Applications in its Settings.'
            : 'Wait for CoreLive’s update service or check for updates in the application.',
        )
      return instance
    } finally {
      clearTimeout(timeout)
    }
  }
  const menu = () => {
    const instance = deps.menu()
    if (!instance)
      throw new McpActionError(
        'menu-unavailable',
        'Wait for the CoreLive application menu to load.',
      )
    return instance
  }
  if ('window' in call.args) {
    // Only these catalog entries accept a window target. The renderer origin is independently checked.
    return applyWindowRole(
      deps,
      runtime,
      call.name as WindowRole,
      call.args.window,
    )
  }
  const actions: McpActions = {
    read_settings: () => {
      const snap = controller.getSnapshot()
      return {
        version: app.getVersion(),
        preferences: snap.phase === 'ready' ? snap.workspace.preferences : null,
        opacity: windows.getLiveEditorOpacity(),
        alwaysOnTop: windows.getLiveEditorAlwaysOnTop(),
        hideOnAppSwitch: windows.getLiveEditorHideOnAppSwitch(),
        onAllSpaces: windows.getLiveEditorVisibleOnAllWorkspaces(),
        editorBounds: windows.getLiveEditorWindow()?.getBounds() ?? null,
        shortcuts: {
          primary: config.get('shortcuts.toggleLiveEditor', ''),
          secondary: config.get('shortcuts.toggleLiveEditorSecondary', ''),
        },
        hideDockIcon: config.get('behavior.hideAppIcon', false),
        menuBarVisible: config.get('behavior.showInMenuBar', true),
        startAtLogin: app.getLoginItemSettings().openAtLogin,
        shortcutSound: {
          enabled: config.get('behavior.shortcutOpenSoundEnabled', false),
          selection: config.get(
            'behavior.shortcutOpenSoundSelection',
            DEFAULT_SHORTCUT_OPEN_SOUND_SELECTION,
          ),
          choices: ['shuffle', ...SHORTCUT_OPEN_SOUND_CUES.map((c) => c.id)],
        },
      }
    },
    set_editor_shortcut: async (args) =>
      saved(
        await applyNativeSetting(
          args.slot === 'primary'
            ? 'live-editor-config-set-shortcut'
            : 'live-editor-config-set-shortcut-secondary',
          args.accelerator,
        ),
        'unknown',
      ),
    set_editor_on_all_spaces: (args) => {
      const { persisted, applied } =
        windows.setLiveEditorVisibleOnAllWorkspaces(args.enabled)
      return saved(persisted, applied ? 'partial' : 'unknown')
    },
    set_editor_always_on_top: (args) => {
      const { persisted, applied } = windows.setLiveEditorAlwaysOnTop(
        args.enabled,
      )
      return saved(persisted, applied ? 'partial' : 'unknown')
    },
    set_editor_hide_on_app_switch: (args) =>
      saved(
        windows.setLiveEditorHideOnAppSwitch(args.enabled).persisted,
        'unknown',
      ),
    set_editor_opacity: (args) => {
      const { opacity, persisted, applied } = windows.setLiveEditorOpacity(
        args.opacity,
      )
      return {
        ...saved(persisted, applied ? 'partial' : 'unknown'),
        opacity,
        applied,
      }
    },
    set_editor_bounds: (args) => {
      const win = windows.getLiveEditorWindow()
      if (!win || win.isDestroyed())
        throw new McpActionError('window-unavailable', 'Open LiveEditor first.')
      win.setBounds(args)
      return { status: 'applied', bounds: win.getBounds() }
    },
    set_shortcut_sound_enabled: (args) =>
      saved(
        config.set('behavior.shortcutOpenSoundEnabled', args.enabled),
        'partial',
      ),
    set_shortcut_sound: (args) =>
      saved(
        config.set('behavior.shortcutOpenSoundSelection', args.selection),
        'partial',
      ),
    preview_shortcut_sound: (args) => {
      if (!isShortcutOpenSoundSelection(args.selection))
        throw new McpActionError(
          'invalid-input',
          'Choose a sound listed by read_settings.',
        )
      sound.play(args.selection)
      return { status: 'requested' }
    },
    set_dock_icon_hidden: async (args) =>
      saved(
        await applyNativeSetting('settings:setHideAppIcon', args.enabled),
        'partial',
      ),
    set_menu_bar_visible: async (args) =>
      saved(
        await applyNativeSetting('settings:setShowInMenuBar', args.enabled),
        'partial',
      ),
    set_start_at_login: async (args) => {
      const isSaved = await applyNativeSetting(
        'settings:setStartAtLogin',
        args.enabled,
      )
      if (args.enabled && !isSaved && deps.needsMove())
        throw new McpActionError(
          'operation-refused',
          'CoreLive starts at login only from the Applications folder. Ask the user to press Move to Applications in its Settings.',
        )
      return saved(isSaved)
    },
    reset_settings_window_size: () => {
      const { persisted, applied } = windows.resetSettingsPopoverSize()
      return { ...saved(persisted, applied ? 'partial' : 'unknown'), applied }
    },
    open_config_file: async () => {
      const path = config.provideFile()
      if (path === null)
        throw new McpActionError(
          'storage-failed',
          'CoreLive could not write its settings file. Ask the user to make room on the disk, then try again.',
        )
      return openForAgent(pathToFileURL(path).href, path)
    },
    open_live_editor: () =>
      windowAnswer(
        'LiveEditor',
        'or to open it with its shortcut',
        windows.openLiveEditorBehind(),
      ),
    hide_live_editor: async () => {
      requireNoDialog(deps)
      if (!(await windows.hideLiveEditor()))
        throw new McpActionError(
          'flush-failed',
          'Save pending LiveEditor writing and retry hiding the window.',
        )
      return { status: 'hidden' }
    },
    open_settings: () =>
      windowAnswer(
        'Settings',
        'or to open it with CoreLive ▸ Settings...',
        windows.openSettingsBehind(),
      ),
    open_dashboard: async () =>
      openForAgent(`${windows.getDashboardOrigin()}/home`),
    open_exp: async () => openForAgent(`${windows.getDashboardOrigin()}/exp`),
    read_update_status: async () => ({
      version: app.getVersion(),
      ...(await updater()).getUpdateStatus(),
    }),
    check_for_updates: async () => {
      const instance = await updater()
      await instance.manualCheckForUpdates()
      return { status: 'checked', ...instance.getUpdateStatus() }
    },
    download_update: async () => {
      if (!(await updater()).startAvailableDownload())
        throw new McpActionError(
          'update-unavailable',
          'Check for an available update before downloading.',
        )
      return { status: 'started' }
    },
    restart_to_update: async () => {
      if (!(await (await updater()).quitAndInstall()))
        throw new McpActionError(
          'update-not-applied',
          'Check the downloaded update and save pending writing.',
        )
      return { status: 'restart-requested' }
    },
    open_about: () => {
      requireKeyboardElsewhere(
        'Ask the user to choose CoreLive ▸ About CoreLive in the menu bar.',
      )
      windows.stopFloatingWhileHidden()
      // The non-modal About panel is used here; the menu's parentless message
      // box enters a nested modal runloop on macOS and would freeze the bridge.
      app.setAboutPanelOptions({
        applicationName: app.getName(),
        applicationVersion: withStage(app.getVersion()),
        version: `Electron ${process.versions.electron}, Node.js ${process.versions.node}`,
        copyright: 'Copyright © 2025 CoreLive',
        credits:
          `Write tasks in LiveEditor, check them off, and see every finished line on your Activity Heatmap.\n\n${RELEASE_STAGE_NOTE}`.trim(),
      })
      app.showAboutPanel()
      return windowAnswer(
        'About CoreLive',
        'or to open it with CoreLive ▸ About CoreLive',
        'opened',
      )
    },
    show_keyboard_shortcuts: async () => {
      const askTheUser =
        'Ask the user to choose Help ▸ Keyboard Shortcuts in the menu bar.'
      requireKeyboardElsewhere(askTheUser)
      const host = await dialogHost(deps)
      // Somebody can have come to CoreLive while Settings was loading.
      requireKeyboardElsewhere(askTheUser)
      menu().showKeyboardShortcuts(host)
      return windowAnswer(
        'the list of keyboard shortcuts',
        'or to open it with Help ▸ Keyboard Shortcuts',
        'opened',
      )
    },
    open_documentation: async () => openForAgent(DOCUMENTATION_URL),
    open_project_page: async () => openForAgent(WEBSITE_URL),
    open_issue_tracker: async () =>
      openForAgent('https://github.com/laststance/corelive/issues'),
    quit_corelive: async () => {
      if (!(await deps.prepareQuit()))
        throw new McpActionError(
          'flush-failed',
          'Keep CoreLive open and save pending writing.',
        )
      setImmediate(() => app.quit())
      return { status: 'quit-requested' }
    },
    hide_corelive: () => {
      app.hide()
      return { status: 'hidden' }
    },
    hide_other_applications: () => sendMenuAction('hideOtherApplications:'),
    show_all_applications: () => sendMenuAction('unhideAllApplications:'),
    bring_windows_to_front: () => sendMenuAction('arrangeInFront:'),
  }
  return dispatchMcpAction(actions, call)
}

/**
 * Opens Settings behind, as the window that a dialog of an agent hangs on.
 *
 * A parentless macOS message box runs a nested modal loop that blocks bridge replies. On LiveEditor, the dialog
 * would wait for the first letters of the person who comes back to write.
 * @throws When Settings does not appear.
 * @example menu().showKeyboardShortcuts(await dialogHost(deps))
 */
async function dialogHost(deps: NativeActionContext): Promise<BrowserWindow> {
  const opened = deps.windows.openSettingsBehind()
  const settings = deps.windows.getSettingsWindow()
  if (settings && !settings.isDestroyed()) {
    // macOS draws no dialog on a window that is not on the screen yet. The event `show` never comes for one that
    // the front window covers completely.
    if (opened === 'opening')
      await once(settings, 'ready-to-show', {
        signal: AbortSignal.timeout(OWNER_START_TIMEOUT_MS),
      })
    return settings
  }
  throw new McpActionError(
    'window-unavailable',
    'Open a CoreLive window first.',
  )
}

/**
 * Opens a page or a file for an agent, behind the window in use.
 * @param address - What the browser or the editor opens.
 * @param shown - How the agent names it to the user when nothing opened, such as the path of a file.
 * @throws With that name, when its app is in front or no app opens it.
 * @example await openForAgent('https://corelive.app/exp')
 */
async function openForAgent(address: string, shown = address) {
  const opened = await openBehind(address).catch(() => {
    throw new McpActionError(
      'open-failed',
      `macOS could not open it. Give the user this address: ${shown}`,
      'none',
      { address: shown },
    )
  })
  if (opened === 'app-in-front')
    throw new McpActionError(
      opened,
      `Give the user this address, so that they open it when they want: ${shown}`,
      'none',
      { address: shown },
    )
  return {
    status: opened,
    place: 'behind',
    address: shown,
    nextAction:
      'It is open behind the window in front, and the user kept the keyboard. Tell the user which app to switch to.',
  }
}

/** Sends an allowlisted selector supplied by the app menu to AppKit.
 * @example sendMenuAction('arrangeInFront:')
 */
function sendMenuAction(selector: string) {
  Menu.sendActionToFirstResponder(selector)
  return { status: 'requested' }
}
