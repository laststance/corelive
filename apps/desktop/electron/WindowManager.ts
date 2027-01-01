/**
 * @fileoverview Window Manager for Electron Application
 *
 * This module manages all application windows (BrowserWindow instances).
 * In Electron, windows are the primary UI containers that display web content.
 *
 * Key responsibilities:
 * - Create and configure windows with proper security settings
 * - Manage window lifecycle (show, hide, close)
 * - Coordinate with WindowStateManager for position persistence
 * - Handle window-specific events and behaviors
 * - Support the three desktop surfaces: LiveEditor panel, login window, Settings popover
 *
 * @module electron/WindowManager
 */

import path from 'path'
import { fileURLToPath } from 'url'

import {
  ERR_ABORTED,
  HTTP_ERROR_STATUS_MIN,
  LOGIN_WINDOW_HEIGHT_PX,
  LOGIN_WINDOW_WIDTH_PX,
  PANEL_LOAD_MAX_RETRIES,
  PANEL_LOAD_RETRY_BASE_MS,
  SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
  SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
  SETTINGS_POPOVER_OLD_DEFAULT_SIZES_PX,
  SETTINGS_POPOVER_MAX_HEIGHT_PX,
  SETTINGS_POPOVER_MAX_WIDTH_PX,
  SETTINGS_POPOVER_MIN_HEIGHT_PX,
  SETTINGS_POPOVER_MIN_WIDTH_PX,
  SETTINGS_POPOVER_RESIZE_DEBOUNCE_MS,
} from '@corelive/desktop-contract/constants'
import { app, BrowserWindow, dialog, nativeTheme, screen } from 'electron'
import type { WebContents } from 'electron'

import { showBehind, type WindowForAgent } from './behind'
import type { ConfigManager } from './ConfigManager'
import {
  LOGIN_WINDOW_BACKGROUND_DARK,
  LOGIN_WINDOW_BACKGROUND_LIGHT,
} from './constants'
import { typedSend } from './ipc/typedSend'
import { log } from './logger'
import {
  isLocalEditorDocument,
  isLocalSettingsDocument,
  LOCAL_EDITOR_URL,
  LOCAL_SETTINGS_URL,
} from './offline/localEditorOrigin'
import type { LoginWindowObserver } from './offline/SignInCoordinator'
import { clampDimension } from './utils/clampDimension'
import { isDevToolsEnabled } from './utils/debugMode'
import type { WindowStateManager, WindowOptions } from './WindowStateManager'

// Resolve __dirname for ES modules
// @ts-ignore - import.meta.url is valid at runtime (electron-vite handles this)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// ============================================================================
// Type Definitions
// ============================================================================

/** Where the window buttons stand in Settings; its page leaves this corner free. */
const SETTINGS_BUTTONS_PLACE = { x: 16, y: 16 }
/** The space between LiveEditor and Settings beside it. */
const SETTINGS_GAP_PX = 12
/** A page of LiveEditor that dies again within this time is not loaded again by itself. */
const RELOAD_AGAIN_AFTER_MS = 60_000
/** How long macOS may take to give the keyboard from one window to the next. */
const FOCUS_CHANGE_MS = 100

/** How a panel that failed to load is retried, dismissed and parented by {@link WindowManager.recoverPanelFromLoadFailure}. */
interface PanelLoadRecoveryOptions {
  /** Bundled asset failures need reinstall guidance, never a connectivity instruction. */
  localEditor?: boolean
  /** Names the bundled window in the recovery dialog (defaults to LiveEditor). */
  localName?: string
  /** Reloads the panel route; run by each backoff retry and by the dialog's Retry button. */
  retry: () => void
  /** Run when the user picks Close in the recovery dialog. */
  dismiss: () => void
  /** Window to show and attach the dialog to, or null for an app-modal dialog (hidden transparent panels). */
  parent: BrowserWindow | null
  /** HTTP status of the error page when the failure was a 4xx/5xx rather than a network error. */
  httpStatus?: number
}

// ============================================================================
// Window Manager Class
// ============================================================================

/**
 * Manages all application windows and their lifecycle.
 *
 * Why a dedicated manager?
 * - Centralizes window creation logic (DRY principle)
 * - Ensures consistent security settings across all windows
 * - Coordinates state persistence with WindowStateManager
 * - Provides clean API for window operations
 * - Handles platform-specific window behaviors
 */
export class WindowManager {
  /** Fixed-size sign-in window (`/login-shell`), opened from Settings ▸ Account; the editor never depends on it. */
  private loginWindow: BrowserWindow | null

  /**
   * True from a login-window handoff ({@link completeLogin}) until LiveEditor is
   * actually revealed or the user logs out. While set, repeated sign-in reports
   * are ignored so a LiveEditor load failure that re-shows the login window can
   * never ping-pong back into another handoff.
   */
  private loginHandoffPending: boolean
  /** Settings sign-in coordinator hook; null when no Settings sign-in is tracked (DA6). */
  private loginObserver: LoginWindowObserver | null = null

  /**
   * Per-window load-failure retry bookkeeping for {@link recoverPanelFromLoadFailure}.
   * Keyed weakly so the state dies with its window: a replacement window always
   * starts a fresh retry budget, and a stale retry timer cannot touch it.
   */
  private readonly loadRecovery = new WeakMap<
    BrowserWindow,
    { attempts: number; pending: boolean }
  >()

  /** Frameless transparent LiveEditor Note panel */
  private liveEditorWindow: BrowserWindow | null
  /** True after the bundled editor document has loaded in this window. */
  private liveEditorHasLoadedOnce: boolean
  /** True while the bundled editor assets are loading for a requested reveal. */
  private liveEditorRevealPending: boolean
  /** Cancels the current delayed LiveEditor reveal watcher, if one is active. */
  private cancelLiveEditorReveal: (() => void) | null
  /** True after a cancelled/failed asset load needs retry before reveal. */
  private liveEditorNeedsReloadBeforeReveal: boolean
  /** When a dead page was loaded again by itself the last time. */
  private liveEditorReloadedAt = -Infinity

  /** Settings window */
  private settingsWindow: BrowserWindow | null
  private settingsNeedsReload = false
  /** True until the first page of a new Settings window is drawn. */
  private settingsIsLoading = false

  /**
   * Windows that an AI agent opened and nobody has come to yet. They stay behind, do not float above other
   * apps, and ask nothing when they cannot load. {@link comeToFront} takes one out.
   */
  private readonly openedBehind = new WeakSet<BrowserWindow>()
  /** True from {@link stopFloatingWhileHidden} until the person comes back to CoreLive. */
  private hasStoppedFloating = false

  /** Whether running in development mode */
  private isDev: boolean

  /** URL of the Next.js server */
  private dashboardUrl: string | null

  /** Manages user settings */
  private configManager: ConfigManager | null

  /** Handles window state persistence */
  private windowStateManager: WindowStateManager | null

  /** Callback to get tray icon bounds for popover positioning */
  private getTrayBoundsProvider: (() => Electron.Rectangle | null) | null

  /** A pending hide is cancelled by a subsequent show/toggle intent. */
  private hideRequest = 0
  private hidePending = false
  /** True while LiveEditor is away only because the writer switched apps, so coming back shows it. */
  private hiddenByAppSwitch = false

  /** Whether an Open, Save or message dialog hangs on the LiveEditor window. */
  private isLiveEditorSheetOpen = false
  private beforeEditorHide: () => Promise<boolean> = async () => true
  private onEditorShown: () => void = () => undefined
  private closingForQuit = false

  /** 500 ms blur-guard timer set by `will-resize` to keep the window open during drag. */
  private settingsResizeDebounceTimer: ReturnType<typeof setTimeout> | null

  /** 200 ms debounce timer for persisting the Settings popover size after `resize`. */
  private settingsPersistDebounceTimer: ReturnType<typeof setTimeout> | null

  /**
   * True while the user is manually dragging the Settings popover edge.
   * Prevents the blur→hide handler from closing the window mid-resize.
   */
  private settingsWindowIsResizing: boolean
  /** How the Mac writes hours; main reads it before the first window. */
  hourCycle: 'h12' | 'h23' = 'h23'
  /** The writer follows steps in another app, see {@link keepSettingsOpen}. */
  private settingsStaysOpen = false

  /**
   * Creates a new WindowManager instance.
   *
   * @param dashboardUrl - URL of the Dashboard server (null uses production).
   * @param configManager - Manages user settings
   * @param windowStateManager - Handles window state persistence
   */
  constructor(
    dashboardUrl: string | null = null,
    configManager: ConfigManager | null = null,
    windowStateManager: WindowStateManager | null = null,
  ) {
    this.loginWindow = null
    this.loginHandoffPending = false
    this.liveEditorWindow = null
    this.liveEditorHasLoadedOnce = false
    this.liveEditorRevealPending = false
    this.cancelLiveEditorReveal = null
    this.liveEditorNeedsReloadBeforeReveal = false
    this.settingsWindow = null
    this.isDev = process.env.NODE_ENV === 'development'
    this.dashboardUrl = dashboardUrl
    this.configManager = configManager
    this.windowStateManager = windowStateManager
    this.getTrayBoundsProvider = null
    this.settingsResizeDebounceTimer = null
    this.settingsPersistDebounceTimer = null
    this.settingsWindowIsResizing = false
  }

  /**
   * Sets the callback used to retrieve tray icon bounds for popover positioning.
   *
   * @param provider - Callback returning tray icon rectangle or null
   * @example
   * windowManager.setTrayBoundsProvider(() => trayManager.getTrayBounds())
   */
  setTrayBoundsProvider(provider: () => Electron.Rectangle | null): void {
    this.getTrayBoundsProvider = provider
  }

  /**
   * Applies the macOS Spaces-following behavior to a utility panel window.
   *
   * Electron exposes this through `setVisibleOnAllWorkspaces`, but it is only
   * meaningful on macOS for CoreLive's use case. The guard keeps Linux/Windows
   * behavior unchanged while still allowing the setting to be stored.
   *
   * @param browserWindow - Panel to update, if it currently exists
   * @param enabled - true keeps the window visible across Spaces/desktops
   * @example
   * this.applyVisibleOnAllWorkspaces(this.liveEditorWindow, true)
   */
  private applyVisibleOnAllWorkspaces(
    browserWindow: BrowserWindow | null,
    enabled: boolean,
  ): boolean {
    if (process.platform !== 'darwin') return false
    if (!browserWindow || browserWindow.isDestroyed()) return false

    // Include fullscreen Spaces so the panel behaves like Raycast Notes during
    // Mission Control desktop changes, not only normal desktop switches.
    browserWindow.setVisibleOnAllWorkspaces(enabled, {
      visibleOnFullScreen: enabled,
      skipTransformProcessType: true,
    })
    return true
  }

  /**
   * Applies the always-on-top flag to a live panel window (no-op when the window
   * is absent or destroyed). Sibling of {@link applyVisibleOnAllWorkspaces}.
   * @param browserWindow - Target panel window, or null when not open.
   * @param enabled - true pins the window above others; false unpins it.
   */
  private applyAlwaysOnTop(
    browserWindow: BrowserWindow | null,
    enabled: boolean,
  ): boolean {
    if (!browserWindow || browserWindow.isDestroyed()) return false
    // setAlwaysOnTop's default window level (above normal windows, below
    // menus) is the right one for these utility panels.
    browserWindow.setAlwaysOnTop(enabled)
    return true
  }

  /** Lets a window float above other apps again when its setting says so. Settings always does.
   * @example this.floatAsSet(liveEditor)
   */
  private floatAsSet(window: BrowserWindow): void {
    this.applyAlwaysOnTop(
      window,
      window === this.settingsWindow ||
        (window === this.liveEditorWindow && this.getLiveEditorAlwaysOnTop()),
    )
  }

  /**
   * Gives a window of an agent to the person: from now on it floats as it always does.
   *
   * Each way of the person to open a window calls it before the window shows, and {@link noticeVisit} calls
   * it for a click. A window that no agent opened stays as it is.
   * @example this.comeToFront(settings)
   */
  private comeToFront(window: BrowserWindow): void {
    if (this.openedBehind.delete(window)) this.floatAsSet(window)
  }

  /**
   * Counts the focus of a window of an agent as the visit of the person, when it is still there a moment
   * later. When somebody comes back to CoreLive, macOS can give the keyboard to one window and at once to
   * the next.
   * @param onVisit - What else happens at the first visit.
   * @example settings.on('focus', () => this.noticeVisit(settings))
   */
  private noticeVisit(window: BrowserWindow, onVisit?: () => void): void {
    if (!this.openedBehind.has(window)) return
    setTimeout(() => {
      if (window.isDestroyed() || !window.isFocused()) return
      this.comeToFront(window)
      onVisit?.()
    }, FOCUS_CHANGE_MS)
  }

  /**
   * Shows a hidden window for an agent, right behind the one in use. The person keeps the keyboard.
   * @example this.showForAgent(settings)
   */
  private showForAgent(window: BrowserWindow): void {
    this.stopFloatingWhileHidden()
    this.openedBehind.add(window)
    window.setAlwaysOnTop(false)
    showBehind(
      window,
      this.isLiveEditorSheetOpen ? this.liveEditorWindow : null,
    )
  }

  /**
   * Keeps the windows of a hidden CoreLive from standing over the app in front. Whatever an agent shows
   * then, also the About panel, makes macOS bring back all of them. They float again when the person comes
   * to CoreLive, see {@link followAppSwitches}.
   * @example windowManager.stopFloatingWhileHidden()
   */
  stopFloatingWhileHidden(): void {
    if (!app.isHidden()) return
    this.hasStoppedFloating = true
    this.applyAlwaysOnTop(this.liveEditorWindow, false)
    this.applyAlwaysOnTop(this.settingsWindow, false)
  }

  /** Ends {@link stopFloatingWhileHidden}. A window of an agent waits on for its first visit.
   * @example this.floatAgain()
   */
  private floatAgain(): void {
    if (!this.hasStoppedFloating) return
    this.hasStoppedFloating = false
    for (const window of [this.liveEditorWindow, this.settingsWindow])
      if (window && !this.openedBehind.has(window)) this.floatAsSet(window)
  }

  /**
   * Reads whether the LiveEditor panel should follow macOS Spaces (config-backed, default off).
   *
   * @returns true when LiveEditor stays visible across desktops
   * @example
   * const enabled = windowManager.getLiveEditorVisibleOnAllWorkspaces()
   */
  getLiveEditorVisibleOnAllWorkspaces(): boolean {
    return (
      this.configManager?.get<boolean>(
        'liveEditor.visibleOnAllWorkspaces',
        false,
      ) ?? false
    )
  }

  /**
   * Persists and applies the "show on all Mac desktops" setting.
   *
   * Called from Settings via IPC. An open LiveEditor updates immediately; a
   * window created later reads the persisted config during creation.
   *
   * @param enabled - true keeps LiveEditor visible across Spaces
   * @returns The requested value and whether it was persisted and applied to a window
   * @example
   * windowManager.setLiveEditorVisibleOnAllWorkspaces(true)
   */
  setLiveEditorVisibleOnAllWorkspaces(enabled: boolean): {
    enabled: boolean
    persisted: boolean
    applied: boolean
  } {
    const persisted =
      this.configManager?.set('liveEditor.visibleOnAllWorkspaces', enabled) ??
      false
    const applied = this.applyVisibleOnAllWorkspaces(
      this.liveEditorWindow,
      enabled,
    )
    return { enabled, persisted, applied }
  }

  /**
   * Saves the setting for the switches in Settings and LiveEditor; see {@link saveLiveEditorAlwaysOnTop}.
   * @param enabled - The switch's new position.
   * @returns The saved value.
   * @throws When the setting could not be written; the window is as before then.
   * @example windowManager.saveLiveEditorVisibleOnAllWorkspaces(true) // => true
   */
  saveLiveEditorVisibleOnAllWorkspaces(enabled: boolean): boolean {
    const before = this.getLiveEditorVisibleOnAllWorkspaces()
    queueMicrotask(() => this.tellSettings())
    if (this.setLiveEditorVisibleOnAllWorkspaces(enabled).persisted)
      return enabled
    this.setLiveEditorVisibleOnAllWorkspaces(before)
    throw new Error('Could not save the setting')
  }

  /**
   * Reads LiveEditor's always-on-top setting (config-backed, default off).
   * LiveEditor has no in-window pin control, so config is the single source of truth.
   * @returns true when the LiveEditor panel is pinned above other windows.
   */
  getLiveEditorAlwaysOnTop(): boolean {
    return (
      this.configManager?.get<boolean>('liveEditor.alwaysOnTop', false) ?? false
    )
  }

  /**
   * Persists + applies LiveEditor's always-on-top setting.
   * @param enabled - true pins LiveEditor above other windows; false unpins it.
   * @returns The requested value and whether it was persisted and applied to a window
   * @example windowManager.setLiveEditorAlwaysOnTop(true)
   */
  setLiveEditorAlwaysOnTop(enabled: boolean): {
    enabled: boolean
    persisted: boolean
    applied: boolean
  } {
    const persisted =
      this.configManager?.set('liveEditor.alwaysOnTop', enabled) ?? false
    const panel = this.liveEditorWindow
    // One that an agent opened floats only once somebody has come to it.
    const isWaiting = panel !== null && this.openedBehind.has(panel)
    const applied = this.applyAlwaysOnTop(panel, enabled && !isWaiting)
    return { enabled, persisted, applied }
  }

  /**
   * Saves the setting for the Settings switch, which shows an error only for a refused call.
   * An agent gets the unsaved change reported instead; here the window would contradict the switch.
   * @param enabled - The switch's new position.
   * @returns The saved value.
   * @throws When the setting could not be written; the window is as before then.
   * @example windowManager.saveLiveEditorAlwaysOnTop(true) // => true
   */
  saveLiveEditorAlwaysOnTop(enabled: boolean): boolean {
    const before = this.getLiveEditorAlwaysOnTop()
    if (this.setLiveEditorAlwaysOnTop(enabled).persisted) return enabled
    this.setLiveEditorAlwaysOnTop(before)
    throw new Error('Could not save the setting')
  }

  /**
   * Reads whether LiveEditor goes away when another app becomes active (config-backed, default off).
   * @returns true when {@link hideLiveEditorOnAppSwitch} may hide the panel.
   * @example windowManager.getLiveEditorHideOnAppSwitch() // => false
   */
  getLiveEditorHideOnAppSwitch(): boolean {
    return (
      this.configManager?.get<boolean>('liveEditor.hideOnAppSwitch', false) ??
      false
    )
  }

  /**
   * Persists whether LiveEditor goes away when another app becomes active.
   * Settings and agents call it. The next app switch reads the value, so nothing has to be applied.
   * @param enabled - true hides LiveEditor on an app switch; false leaves it on screen.
   * @returns The requested value and whether it was persisted.
   * @example windowManager.setLiveEditorHideOnAppSwitch(true)
   */
  setLiveEditorHideOnAppSwitch(enabled: boolean): {
    enabled: boolean
    persisted: boolean
  } {
    const before = this.getLiveEditorHideOnAppSwitch()
    const persisted =
      this.configManager?.set('liveEditor.hideOnAppSwitch', enabled) ?? false
    // The next app switch reads this value, and the switch in Settings went back.
    if (!persisted)
      this.configManager?.set('liveEditor.hideOnAppSwitch', before)
    return { enabled, persisted }
  }

  /**
   * Saves the setting for the Settings switch, which shows an error only for a refused call.
   * @param enabled - The switch's new position.
   * @returns The saved value.
   * @throws When the setting could not be written; it would otherwise look saved until a restart.
   * @example windowManager.saveLiveEditorHideOnAppSwitch(true) // => true
   */
  saveLiveEditorHideOnAppSwitch(enabled: boolean): boolean {
    if (!this.setLiveEditorHideOnAppSwitch(enabled).persisted)
      throw new Error('Could not save the setting')
    return enabled
  }

  /**
   * Starts hiding and showing LiveEditor with app switches. `main.ts` calls it once at startup.
   *
   * `did-become-active` also fires for Command+Tab, unlike `activate`.
   * @param app - Electron's app; both events exist on macOS only.
   * @example windowManager.followAppSwitches(app)
   */
  followAppSwitches(app: Pick<Electron.App, 'on'>): void {
    app.on('did-resign-active', () => {
      this.hideSettingsOnAppSwitch()
      void this.hideLiveEditorOnAppSwitch().catch((error: unknown) => {
        log.error('Failed to hide LiveEditor on app switch:', error)
      })
    })
    app.on('did-become-active', () => {
      this.floatAgain()
      this.restoreLiveEditorAfterAppSwitch()
    })
  }

  /**
   * Hides LiveEditor after the writer switched to another app, when they asked for that in Settings.
   *
   * {@link followAppSwitches} calls it on the app's `did-resign-active` event. A window's `blur` would not do: it
   * also fires when CoreLive's own Settings takes the keyboard. {@link hideLiveEditor} saves the
   * draft first and leaves the panel visible when that fails.
   * @returns True if this switch hid the panel.
   * @example await windowManager.hideLiveEditorOnAppSwitch()
   */
  async hideLiveEditorOnAppSwitch(): Promise<boolean> {
    const panel = this.liveEditorWindow
    if (
      this.closingForQuit ||
      this.isLiveEditorSheetOpen ||
      // It is already going away on purpose; taking over would bring it back on return.
      this.hidePending ||
      // An opening the writer just asked for must still arrive.
      this.liveEditorRevealPending ||
      !panel ||
      panel.isDestroyed() ||
      !panel.isVisible() ||
      !this.getLiveEditorHideOnAppSwitch()
    )
      return false
    const hiding = this.hideLiveEditor()
    // Set while the save still runs: coming back at once then cancels the hide.
    this.hiddenByAppSwitch = true
    return hiding
  }

  /**
   * Puts Settings away when another app is clicked while LiveEditor has the keyboard.
   *
   * Settings itself gets no `blur` then, see {@link createSettingsWindow}. It stays while the writer
   * follows steps in another app, and while it waits behind for somebody who has not seen it yet.
   * @example windowManager.hideSettingsOnAppSwitch()
   */
  private hideSettingsOnAppSwitch(): void {
    const settings = this.settingsWindow
    if (this.settingsStaysOpen || !settings || settings.isDestroyed()) return
    if (settings.isVisible() && !this.openedBehind.has(settings))
      settings.hide()
  }

  /**
   * Shows LiveEditor again when the writer comes back to CoreLive after a switch hid it.
   *
   * {@link followAppSwitches} calls it on the app's `did-become-active` event. Without it CoreLive would come to the front with no window. A LiveEditor that was put away on purpose
   * stays away, and an open Settings or login window keeps the keyboard. One that an agent opened and nobody
   * has seen does not: macOS gives it the keyboard after this event when it got the click.
   * @returns True if this return asked for LiveEditor to be shown.
   * @example windowManager.restoreLiveEditorAfterAppSwitch()
   */
  restoreLiveEditorAfterAppSwitch(): boolean {
    if (!this.hiddenByAppSwitch || this.closingForQuit) return false
    const isOtherWindowInUse = [this.settingsWindow, this.loginWindow].some(
      (window) =>
        window &&
        !window.isDestroyed() &&
        window.isVisible() &&
        !this.openedBehind.has(window),
    )
    if (isOtherWindowInUse) return false
    this.showLiveEditor()
    return true
  }

  /**
   * Reads the size that the Settings window opens with; {@link createSettingsWindow} calls it.
   *
   * A config file that holds exactly an old default gets the new one, because nobody chose that
   * size. Any other size inside the limits stays, and a broken one falls back to the default.
   * @returns The width and the height in points.
   * @example const { width, height } = this.readSettingsPopoverSize()
   */
  private readSettingsPopoverSize(): { width: number; height: number } {
    const width = this.configManager?.get<number>(
      'settingsPopover.width',
      SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
    )
    const height = this.configManager?.get<number>(
      'settingsPopover.height',
      SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
    )
    const isOldDefault = SETTINGS_POPOVER_OLD_DEFAULT_SIZES_PX.some(
      (size) => size.width === width && size.height === height,
    )
    return {
      width: clampDimension(
        isOldDefault ? undefined : width,
        SETTINGS_POPOVER_MIN_WIDTH_PX,
        SETTINGS_POPOVER_MAX_WIDTH_PX,
        SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
      ),
      height: clampDimension(
        isOldDefault ? undefined : height,
        SETTINGS_POPOVER_MIN_HEIGHT_PX,
        SETTINGS_POPOVER_MAX_HEIGHT_PX,
        SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
      ),
    }
  }

  /**
   * Finds room for Settings beside an open LiveEditor, because most settings change how that looks.
   * @returns The place at the side with room, the right one first, or null when there is none.
   * @example const place = this.placeBesideLiveEditor(740, 680)
   */
  private placeBesideLiveEditor(
    width: number,
    height: number,
  ): { x: number; y: number } | null {
    const panel = this.liveEditorWindow
    if (!panel || panel.isDestroyed() || !panel.isVisible()) return null
    const editor = panel.getBounds()
    const { workArea } = screen.getDisplayMatching(editor)
    const right = editor.x + editor.width + SETTINGS_GAP_PX
    const left = editor.x - SETTINGS_GAP_PX - width
    const x =
      right + width <= workArea.x + workArea.width
        ? right
        : left >= workArea.x
          ? left
          : null
    if (x === null) return null
    const lowest = workArea.y + workArea.height - height
    return { x, y: Math.max(workArea.y, Math.min(editor.y, lowest)) }
  }

  /**
   * Calculates the position for the settings popover window: beside LiveEditor where there is room.
   * Else it centers horizontally under the tray icon with screen-edge clamping.
   * Falls back to primary display center if tray is unavailable.
   *
   * @param windowWidth - Width of the popover window
   * @param windowHeight - Height of the popover window
   * @returns Coordinates for window placement
   */
  private calculateSettingsPopoverPosition(
    windowWidth: number,
    windowHeight: number,
  ): { x: number; y: number } {
    const beside = this.placeBesideLiveEditor(windowWidth, windowHeight)
    if (beside) return beside
    const trayBounds = this.getTrayBoundsProvider?.()

    if (trayBounds) {
      // Center horizontally under the tray icon with 4px gap below
      let x = Math.round(trayBounds.x + trayBounds.width / 2 - windowWidth / 2)
      let y = trayBounds.y + trayBounds.height + 4

      // Clamp to the display containing the tray icon
      const display = screen.getDisplayNearestPoint({
        x: trayBounds.x,
        y: trayBounds.y,
      })
      const { workArea } = display

      // Prevent going off right edge
      if (x + windowWidth > workArea.x + workArea.width) {
        x = workArea.x + workArea.width - windowWidth
      }
      // Prevent going off left edge
      if (x < workArea.x) {
        x = workArea.x
      }
      // If window would go below screen, show above tray instead
      if (y + windowHeight > workArea.y + workArea.height) {
        y = trayBounds.y - windowHeight - 4
      }
      // Ensure top edge is still visible
      if (y < workArea.y) {
        y = workArea.y
      }

      return { x, y }
    }

    // Fallback: center on primary display
    const primaryDisplay = screen.getPrimaryDisplay()
    const { workArea } = primaryDisplay
    return {
      x: Math.round(workArea.x + (workArea.width - windowWidth) / 2),
      y: Math.round(workArea.y + (workArea.height - windowHeight) / 2),
    }
  }

  /**
   * Saves the LiveEditor position and size to persistent storage.
   */
  saveWindowState(): void {
    if (this.windowStateManager && this.liveEditorWindow) {
      this.windowStateManager.updateWindowState(
        'liveEditor',
        this.liveEditorWindow,
      )
    }
  }

  // ==========================================================================
  // Login window
  // ==========================================================================

  /**
   * Create the login window: a fixed-size shell ({@link LOGIN_WINDOW_WIDTH_PX} ×
   * {@link LOGIN_WINDOW_HEIGHT_PX}) that loads the remote `/login-shell`. It is
   * the optional sign-in surface, never a gate: the bundled editor and Settings
   * open without an account. Nothing about it is persisted (no config, no
   * window-state); it is created hidden so callers decide when it appears.
   *
   * @returns The (possibly already-existing) login BrowserWindow.
   * @example
   * windowManager.createLoginWindow().show()
   */
  createLoginWindow(): BrowserWindow {
    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      return this.loginWindow
    }

    log.debug('Creating login window...', { isDev: this.isDev })

    const loginWindow = new BrowserWindow({
      width: LOGIN_WINDOW_WIDTH_PX,
      height: LOGIN_WINDOW_HEIGHT_PX,
      resizable: false,
      center: true,
      // Framed with hidden title bar: the native traffic lights stay visible
      // over the content, the only non-login way to dismiss this window (they
      // work in accessory / no-Dock mode too). Do not add `frame: false` or an
      // off-screen `trafficLightPosition`.
      titleBarStyle: 'hidden',
      skipTaskbar: true,
      show: false,
      hasShadow: true,
      // Pre-paint color follows the OS appearance (Default theme's System pairing)
      // so a dark Mac never flashes white before the login shell paints.
      backgroundColor: nativeTheme.shouldUseDarkColors
        ? LOGIN_WINDOW_BACKGROUND_DARK
        : LOGIN_WINDOW_BACKGROUND_LIGHT,
      webPreferences: {
        additionalArguments: [
          `--corelive-app-origin=${this.getDashboardOrigin()}`,
        ],
        nodeIntegration: false,
        contextIsolation: true,
        // Built by electron-vite and packaged inside `app.asar`, so resolve it
        // relative to `__dirname`; `process.resourcesPath` would miss it.
        preload: path.join(__dirname, '..', 'preload', 'preload-login.cjs'),
        webSecurity: true,
        allowRunningInsecureContent: false,
        sandbox: false,
        devTools: isDevToolsEnabled(
          this.isDev,
          this.configManager?.get('advanced.enableDevTools', false) ?? false,
          process.env,
        ),
      },
    })
    this.loginWindow = loginWindow

    const loginUrl = this.getPanelUrl('login')
    log.debug('Loading login window URL:', loginUrl)
    loginWindow.loadURL(loginUrl)

    // Load-failure recovery (DT7). Per-window closure state, so a replacement
    // window never inherits a predecessor's latch.
    /** Latched on the first real load; after it the renderer owns its own errors. */
    let hasLoadedOnce = false
    /**
     * True between a main-frame failure (network error or HTTP 4xx/5xx page)
     * and the `did-finish-load` Chromium then fires for the error page it
     * commits. Lets the finish handler tell an error-page settle (which must
     * NOT latch `hasLoadedOnce`, or recovery goes silent on a blank window)
     * from a genuine app load.
     */
    let errorPagePendingFinish = false
    const recoveryOptions: PanelLoadRecoveryOptions = {
      retry: () => {
        void loginWindow.webContents.loadURL(loginUrl)
      },
      // Close leaves the app tray-resident; the tray reopens the login window.
      dismiss: () => loginWindow.close(),
      parent: loginWindow,
    }

    loginWindow.on('closed', () => {
      log.debug('Login window closed')
      if (this.loginWindow === loginWindow) this.loginWindow = null
      this.loginObserver?.closed()
    })

    loginWindow.on('ready-to-show', () => {
      log.debug('Login window ready-to-show event')
    })

    // A Settings that floats would cover it, as in {@link showLoginWindow}.
    loginWindow.on('focus', () =>
      this.noticeVisit(loginWindow, () => this.hideSettings()),
    )

    loginWindow.webContents.on('did-finish-load', () => {
      // Chromium fires did-finish-load for the ERROR PAGE too, not only for a
      // real app load. Consume the marker instead of latching (the bug T20
      // native QA caught) so recovery keeps retrying.
      if (errorPagePendingFinish) {
        errorPagePendingFinish = false
        return
      }
      log.debug('Login window content loaded')
      hasLoadedOnce = true
      this.loginObserver?.loaded()
      this.loadRecovery.delete(loginWindow)
    })

    // HTTP 4xx/5xx is a SUCCESSFUL navigation to an error page — it never
    // fires did-fail-load — so the status code on did-navigate is the only
    // signal that corelive.app answered with an error.
    loginWindow.webContents.on(
      'did-navigate',
      (_event, _url, httpResponseCode) => {
        // Reassign, never latch (mirrors the LiveEditor watcher): a retry that
        // outraces Chromium's error-page commit leaves the marker set with no
        // did-finish-load to consume it, so a later SUCCESSFUL navigation must
        // clear it. Latching would make the retry's real did-finish-load look
        // like the error page's, stranding the window at hasLoadedOnce=false
        // with an unreset retry budget.
        errorPagePendingFinish = httpResponseCode >= HTTP_ERROR_STATUS_MIN
        if (!errorPagePendingFinish) return
        if (hasLoadedOnce) return
        // A Settings-initiated sign-in reports the failure itself and closes the window (DX7).
        if (this.loginObserver?.loadFailed()) return
        this.recoverPanelFromLoadFailure(loginWindow, {
          ...recoveryOptions,
          httpStatus: httpResponseCode,
        })
      },
    )

    loginWindow.webContents.on(
      'did-fail-load',
      (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
        // Sub-resource failures and intentional cancellations (ERR_ABORTED
        // fires during a normal redirect chain) are not real document failures.
        if (!isMainFrame || errorCode === ERR_ABORTED) return
        errorPagePendingFinish = true
        // Once loaded, the live renderer owns its error UI — main-process
        // retry is only for a never-loaded (dead) window.
        if (hasLoadedOnce) return
        if (this.loginObserver?.loadFailed()) return
        this.recoverPanelFromLoadFailure(loginWindow, recoveryOptions)
      },
    )

    loginWindow.webContents.on('render-process-gone', (_event, details) => {
      log.error('Login window process gone:', { reason: details.reason })
    })

    return loginWindow
  }

  /**
   * Surface the login window (creating it if needed) when the user chooses Sign in
   * (Settings ▸ Account). Called directly, never via {@link restoreFromTray}, so
   * the window cannot bounce back into LiveEditor while sign-in is pending.
   *
   * @returns Nothing.
   * @example
   * windowManager.showLoginWindow()
   */
  showLoginWindow(): void {
    // Settings stands above all other windows, and would cover the page that somebody just asked for.
    this.hideSettings()
    const loginWindow =
      this.loginWindow && !this.loginWindow.isDestroyed()
        ? this.loginWindow
        : this.createLoginWindow()
    this.comeToFront(loginWindow)
    loginWindow.show()
    loginWindow.focus()
  }

  /**
   * Opens the sign-in window for an agent, behind the window in use. Settings stays, because somebody can be
   * typing in it.
   * @returns What happened. There is no `opening`, because this window also shows while its page loads.
   * @example windowManager.openLoginWindowBehind() // => 'opened'
   */
  openLoginWindowBehind(): WindowForAgent {
    const loginWindow = this.createLoginWindow()
    if (loginWindow.isVisible()) return 'already-open'
    this.showForAgent(loginWindow)
    return 'opened'
  }

  /** Whether a login window currently exists (used to decide if a load timer is needed).
   * @example if (!windowManager.hasLoginWindow()) armTimer()
   */
  hasLoginWindow(): boolean {
    return Boolean(this.loginWindow && !this.loginWindow.isDestroyed())
  }

  /** Closes the login window if open; the Settings Cancel and the unreachable outcome use it.
   * @example windowManager.closeLoginWindow()
   */
  closeLoginWindow(): void {
    if (this.loginWindow && !this.loginWindow.isDestroyed())
      this.loginWindow.close()
  }

  /** Registers the single observer of login-window load and close events (DA6, DX7).
   * @example windowManager.setLoginWindowObserver(observer)
   */
  setLoginWindowObserver(observer: LoginWindowObserver | null): void {
    this.loginObserver = observer
  }

  /** Reveals the local editor after its exact login window reports a signed-in user.
   * The local scene owns preparation/locked/recovery feedback; it never hosts a remote auth page.
   * @example windowManager.completeLogin(event.sender)
   */
  completeLogin(sender: WebContents): void {
    const loginWindow = this.loginWindow
    if (!loginWindow || loginWindow.isDestroyed()) return
    if (loginWindow.webContents !== sender) return
    if (this.loginHandoffPending) return

    if (this.openedBehind.has(loginWindow)) {
      // An agent opened the sign-in, a session was still there, and nobody came to that window.
      this.openLiveEditorBehind()
      loginWindow.close()
      return
    }

    this.loginHandoffPending = true
    this.showLiveEditor()
    // A cached reveal already ran synchronously (latch cleared, login window
    // closed by revealLiveEditorNow); otherwise close the login window here.
    if (this.loginHandoffPending && !loginWindow.isDestroyed()) {
      loginWindow.close()
    }
  }

  /**
   * Clear the login handoff latch so the next sign-in hands off again. Called
   * from `auth-logout`; the other release is a successful LiveEditor reveal.
   *
   * @returns Nothing.
   * @example
   * windowManager.clearLoginHandoff()
   */
  clearLoginHandoff(): void {
    this.loginHandoffPending = false
  }

  // ==========================================================================
  // Panel load-failure recovery
  // ==========================================================================

  /**
   * Drive a never-loaded panel back to life after a main-frame load failure:
   * silently retry with linear backoff, then — once retries are exhausted —
   * surface a NATIVE recovery dialog. Main-process owned because a never-loaded
   * renderer can't render its own error page; the dialog is native (not bundled
   * HTML) because electron-builder can drop asar leaf deps. Idempotent while a
   * retry timer or dialog is in flight for the same window.
   *
   * @param target - The window whose load failed; keys the retry state.
   * @param options - How to retry / dismiss / parent the dialog for this panel.
   * @returns Nothing — schedules a retry or opens the recovery dialog as a side effect.
   * @example
   * // offline boot: retries 3× (800/1600/2400 ms) then shows the dialog
   * this.recoverPanelFromLoadFailure(loginWindow, { retry, dismiss, parent: loginWindow })
   */
  private recoverPanelFromLoadFailure(
    target: BrowserWindow,
    options: PanelLoadRecoveryOptions,
  ): void {
    if (target.isDestroyed()) return

    const state = this.loadRecovery.get(target) ?? {
      attempts: 0,
      pending: false,
    }
    this.loadRecovery.set(target, state)
    // A retry timer or dialog is already in flight — don't stack them.
    if (state.pending) return
    state.pending = true

    // Still within the silent-retry budget: schedule a backed-off reload,
    // bound to the window that ACTUALLY failed (never a replacement).
    if (state.attempts < PANEL_LOAD_MAX_RETRIES) {
      state.attempts += 1
      setTimeout(() => {
        if (target.isDestroyed()) return
        state.pending = false
        options.retry()
      }, PANEL_LOAD_RETRY_BASE_MS * state.attempts)
      return
    }

    // Somebody else has the keyboard, and a dialog would take it. The agent can ask again.
    if (this.openedBehind.has(target)) {
      this.loadRecovery.delete(target)
      options.dismiss()
      return
    }

    // Retries exhausted. Show the parent FIRST: a window-modal sheet attached
    // to a non-visible window may never render on macOS.
    options.parent?.show()
    void this.promptPanelLoadFailure(target, options)
  }

  /**
   * Native "couldn't reach corelive.app" recovery dialog shown when a panel
   * exhausts its silent reload retries. Either choice ends this recovery cycle
   * (a later failure starts a fresh one); Retry reloads, Close runs the panel's
   * dismiss action. Parentless when the panel is a hidden transparent window.
   *
   * @param target - The window being recovered.
   * @param options - Retry / dismiss actions, dialog parent and optional HTTP status.
   * @returns A promise that settles once the user picks Retry or Close.
   * @example
   * void this.promptPanelLoadFailure(loginWindow, options)
   */
  private async promptPanelLoadFailure(
    target: BrowserWindow,
    options: PanelLoadRecoveryOptions,
  ): Promise<void> {
    const messageBoxOptions: Electron.MessageBoxOptions = {
      type: 'warning',
      message: options.localEditor
        ? `Couldn't open ${options.localName ?? 'LiveEditor'}`
        : "Couldn't reach corelive.app",
      detail: options.localEditor
        ? `The bundled ${options.localName ? 'window' : 'editor'} could not be loaded. Retry, or reinstall CoreLive if this continues. Saved writing remains on this Mac.`
        : options.httpStatus === undefined
          ? 'Check your internet connection, then try again.'
          : `corelive.app returned HTTP ${options.httpStatus}. Try again in a moment.`,
      buttons: ['Retry', 'Close'],
      defaultId: 0,
      cancelId: 1,
    }
    const { response } = options.parent
      ? await dialog.showMessageBox(options.parent, messageBoxOptions)
      : await dialog.showMessageBox(messageBoxOptions)

    // Clean slate either way so the next failure restarts the backoff sequence.
    this.loadRecovery.delete(target)
    if (target.isDestroyed()) return

    if (response === 0) {
      options.retry()
      return
    }
    options.dismiss()
  }

  // ==========================================================================
  // LiveEditor panel
  // ==========================================================================

  /**
   * Create the LiveEditor Note window — a frameless, transparent, always-on-top
   * panel that loads the bundled offline editor (`corelive-editor://app/index.html`).
   *
   * Why frameless + transparent: the panel sits over other apps as a calm
   * scratchpad; the renderer paints its own chrome (titlebar, opacity slider).
   *
   * Why we cap opacity 0.30–1.00: lower than 0.30 makes the window
   * undiscoverable; the cap is enforced both here and at config persist time.
   *
   * @returns The (possibly already-existing) LiveEditor BrowserWindow.
   */
  createLiveEditorWindow(): BrowserWindow {
    if (this.liveEditorWindow) {
      return this.liveEditorWindow
    }

    const windowOptions: WindowOptions = this.windowStateManager
      ? this.windowStateManager.getWindowOptions('liveEditor')
      : {
          width: 480,
          height: 640,
          minWidth: 320,
          minHeight: 320,
          maxWidth: 1200,
          frame: false,
          alwaysOnTop: this.getLiveEditorAlwaysOnTop(),
          resizable: true,
          skipTaskbar: true,
        }

    const initialOpacity = this.getLiveEditorOpacity()

    log.debug('Creating LiveEditor window...', {
      windowOptions,
      initialOpacity,
      isDev: this.isDev,
    })

    const liveEditorPreloadPath = path.join(
      __dirname,
      '..',
      'preload',
      'preload-offline-editor.cjs',
    )

    this.liveEditorWindow = new BrowserWindow({
      ...windowOptions,
      webPreferences: {
        additionalArguments: [
          `--corelive-app-origin=${this.getDashboardOrigin()}`,
          `--corelive-hour-cycle=${this.hourCycle}`,
        ],
        nodeIntegration: false,
        contextIsolation: true,
        preload: liveEditorPreloadPath,
        webSecurity: true,
        allowRunningInsecureContent: false,
        sandbox: true,
        devTools: isDevToolsEnabled(
          this.isDev,
          this.configManager?.get('advanced.enableDevTools', false) ?? false,
          process.env,
        ),
      },
      frame: false,
      alwaysOnTop: this.getLiveEditorAlwaysOnTop(),
      skipTaskbar: true,
      resizable: true,
      show: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: true,
      vibrancy: 'under-window',
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: -100, y: -100 },
    })

    this.liveEditorWindow.setOpacity(initialOpacity)

    const liveEditorUrl = this.getPanelUrl('liveEditor')

    log.debug('Loading LiveEditor URL:', liveEditorUrl)
    this.liveEditorHasLoadedOnce = false
    this.liveEditorRevealPending = false
    this.cancelLiveEditorReveal = null
    this.liveEditorNeedsReloadBeforeReveal = false
    void Promise.resolve(this.liveEditorWindow.loadURL(liveEditorUrl)).catch(
      () => undefined,
    )

    this.liveEditorWindow.on('resize', () => {
      if (this.windowStateManager && this.liveEditorWindow) {
        this.windowStateManager.updateWindowStateDebounced(
          'liveEditor',
          this.liveEditorWindow,
        )
      }
    })

    this.liveEditorWindow.on('move', () => {
      if (this.windowStateManager && this.liveEditorWindow) {
        this.windowStateManager.updateWindowStateDebounced(
          'liveEditor',
          this.liveEditorWindow,
        )
      }
    })

    this.liveEditorWindow.on('close', (event) => {
      if (this.closingForQuit) {
        this.saveWindowState()
        return
      }
      // Ordinary close reuses the editor after saving; stop Electron from destroying it.
      event.preventDefault()
      void this.closeLiveEditor()
    })

    this.isLiveEditorSheetOpen = false
    this.liveEditorWindow.on('sheet-begin', () => {
      this.isLiveEditorSheetOpen = true
      // It could cover the question of the sheet.
      this.hideSettings()
    })
    const liveEditor = this.liveEditorWindow
    liveEditor.on('focus', () => {
      this.noticeVisit(liveEditor)
      // Someone who writes again is done with the steps in the other app.
      this.settingsStaysOpen = false
    })
    this.liveEditorWindow.on('sheet-end', () => {
      this.isLiveEditorSheetOpen = false
    })

    this.liveEditorWindow.on('closed', () => {
      log.debug('LiveEditor window closed')
      this.liveEditorWindow = null
      this.liveEditorHasLoadedOnce = false
      this.liveEditorRevealPending = false
      this.cancelLiveEditorReveal = null
      this.liveEditorNeedsReloadBeforeReveal = false
    })

    this.liveEditorWindow.webContents.on(
      'render-process-gone',
      (_event, details) => {
        log.error('LiveEditor process gone:', { reason: details.reason })
        const wasOpen =
          this.liveEditorHasLoadedOnce && details.reason !== 'clean-exit'
        this.cancelPendingLiveEditorReveal()
        this.liveEditorHasLoadedOnce = false
        this.liveEditorNeedsReloadBeforeReveal = true
        if (wasOpen) this.reloadVisibleLiveEditor()
      },
    )

    if (this.windowStateManager) {
      this.windowStateManager.applyWindowState(
        'liveEditor',
        this.liveEditorWindow,
      )
    }

    this.applyVisibleOnAllWorkspaces(
      this.liveEditorWindow,
      this.getLiveEditorVisibleOnAllWorkspaces(),
    )

    return this.liveEditorWindow
  }

  /**
   * Hides the focused LiveEditor or reveals it for menu, tray, IPC, and {@link ShortcutManager} callers.
   * @param onShown - Optional callback fired only after the panel is visibly shown.
   * @returns True when an open was requested, false when it was hidden or canceled.
   * @example
   * windowManager.toggleLiveEditor(() => playOpeningCue())
   */
  toggleLiveEditor(onShown?: () => void): boolean {
    if (this.hidePending) {
      this.showLiveEditor(onShown)
      return true
    }
    if (!this.liveEditorWindow || this.liveEditorWindow.isDestroyed()) {
      this.createLiveEditorWindow()
      this.showLiveEditor(onShown)
      return true
    }

    // Electron also considers panels covered by another app visible; those need focus.
    if (
      this.liveEditorWindow.isVisible() &&
      this.liveEditorWindow.isFocused() &&
      this.liveEditorHasLoadedOnce &&
      !this.liveEditorNeedsReloadBeforeReveal
    ) {
      this.hideLiveEditor()
      return false
    }

    // While it loads for an agent, nobody has asked for it yet, so this press opens it.
    if (
      this.liveEditorRevealPending &&
      !this.openedBehind.has(this.liveEditorWindow)
    ) {
      this.cancelPendingLiveEditorReveal()
      return false
    }

    this.showLiveEditor(onShown)
    return true
  }

  /** Reveals bundled assets without waiting for authentication or connectivity.
   * @example windowManager.showLiveEditor(() => playOpeningCue())
   */
  showLiveEditor(onShown?: () => void): void {
    const panel = this.liveEditorWindow
    if (panel && this.openedBehind.has(panel)) {
      // It may still load for an agent. The person gets a load of their own, with their sound and their view.
      this.cancelPendingLiveEditorReveal()
      this.comeToFront(panel)
    }
    this.requestLiveEditor(onShown)
  }

  /**
   * Opens LiveEditor for an agent, behind the window in use. An open one stays as it is, with its caret and
   * the view that it shows. One that loads for the person still comes to the front.
   * @returns What happened to the window. `already-open` also means that the person is opening it.
   * @example windowManager.openLiveEditorBehind() // => 'opening'
   */
  openLiveEditorBehind(): WindowForAgent {
    const panel = this.createLiveEditorWindow()
    // A window whose page has died is empty. It comes back behind, with a new page.
    if (this.liveEditorNeedsReloadBeforeReveal && panel.isVisible())
      panel.hide()
    if (panel.isVisible()) {
      // One that is going away stays, and typing goes on in it.
      if (this.hidePending) {
        this.cancelLiveEditorHide()
        this.onEditorShown()
      }
      return 'already-open'
    }
    if (this.liveEditorRevealPending)
      return this.openedBehind.has(panel) ? 'opening' : 'already-open'
    this.openedBehind.add(panel)
    this.requestLiveEditor()
    return this.liveEditorRevealPending ? 'opening' : 'opened'
  }

  /** Ends a hide that still saves the draft, so that LiveEditor stays.
   * @example this.cancelLiveEditorHide()
   */
  private cancelLiveEditorHide(): void {
    this.hideRequest++
    this.hidePending = false
    this.hiddenByAppSwitch = false
  }

  /**
   * Shows LiveEditor after an agent wanted to quit or to sign out, and the writing could not be saved.
   * Typing stopped for that save. It goes on here, also in an editor that is already open.
   * @example windowManager.showUnsavedWritingBehind()
   */
  showUnsavedWritingBehind(): void {
    if (this.openLiveEditorBehind() === 'already-open') this.onEditorShown()
  }

  /** Shows LiveEditor now, or once its page has loaded.
   * @example this.requestLiveEditor(() => playOpeningCue())
   */
  private requestLiveEditor(onShown?: () => void): void {
    this.cancelLiveEditorHide()
    const panel =
      !this.liveEditorWindow || this.liveEditorWindow.isDestroyed()
        ? this.createLiveEditorWindow()
        : this.liveEditorWindow
    if (
      this.liveEditorHasLoadedOnce &&
      !this.liveEditorNeedsReloadBeforeReveal
    ) {
      this.revealLiveEditorNow(panel, onShown)
      return
    }
    if (this.liveEditorRevealPending) return
    const reload = this.liveEditorNeedsReloadBeforeReveal
    this.liveEditorNeedsReloadBeforeReveal = false
    this.watchLocalEditorLoad(panel, onShown)
    if (reload) void panel.loadURL(LOCAL_EDITOR_URL).catch(() => undefined)
  }

  /** Presents the loaded local scene, which owns ready/preparing/locked/recovery states.
   * @example this.revealLiveEditorNow(panel, onShown)
   */
  private revealLiveEditorNow(
    panel: BrowserWindow,
    onShown?: () => void,
  ): void {
    this.liveEditorHasLoadedOnce = true
    this.liveEditorNeedsReloadBeforeReveal = false
    // Somebody can be signing in while an agent opens LiveEditor, so that leaves the sign-in alone.
    if (this.openedBehind.has(panel)) this.showForAgent(panel)
    else {
      this.loginHandoffPending = false
      const login = this.loginWindow
      // One that an agent opened waits on behind, because nobody has seen it yet.
      if (login && !login.isDestroyed() && !this.openedBehind.has(login))
        login.close()
      panel.show()
      panel.focus()
    }
    this.onEditorShown()
    onShown?.()
  }

  /** Brings the page back into a window that somebody looks at, after the process of the page is gone.
   * It gives no window the focus: somebody may be writing in another app. A page that dies again soon after is
   * left alone, and the next reveal tries once more.
   * @example this.reloadVisibleLiveEditor()
   */
  private reloadVisibleLiveEditor(): void {
    const panel = this.liveEditorWindow
    if (!panel || panel.isDestroyed() || !panel.isVisible()) return
    const now = Date.now()
    if (now - this.liveEditorReloadedAt < RELOAD_AGAIN_AFTER_MS) return
    this.liveEditorReloadedAt = now
    // A reveal meanwhile waits for this load, and does not begin a second one.
    this.liveEditorNeedsReloadBeforeReveal = false
    void panel.loadURL(LOCAL_EDITOR_URL).then(
      () => {
        this.liveEditorHasLoadedOnce = true
      },
      () => {
        this.liveEditorNeedsReloadBeforeReveal = true
      },
    )
  }

  /** Retries only broken packaged assets; a network/auth failure cannot replace the editor.
   * @example this.watchLocalEditorLoad(panel, onShown)
   */
  private watchLocalEditorLoad(
    panel: BrowserWindow,
    onShown?: () => void,
  ): void {
    const { webContents } = panel
    let stopped = false
    let failed = false
    this.liveEditorRevealPending = true
    const stop = (): void => {
      if (stopped) return
      stopped = true
      webContents.removeListener('did-finish-load', onLoaded)
      webContents.removeListener('did-fail-load', onFailed)
      webContents.removeListener('did-navigate', onNavigate)
      panel.removeListener('closed', stop)
      this.loadRecovery.delete(panel)
      this.liveEditorRevealPending = false
      this.cancelLiveEditorReveal = null
    }
    const recover = (): void => {
      if (stopped) return
      failed = true
      this.recoverPanelFromLoadFailure(panel, {
        localEditor: true,
        retry: () => {
          if (!stopped) {
            failed = false
            void panel.loadURL(LOCAL_EDITOR_URL).catch(() => undefined)
          }
        },
        dismiss: () => {
          stop()
          this.liveEditorNeedsReloadBeforeReveal = true
        },
        parent: null,
      })
    }
    const onLoaded = (): void => {
      if (stopped || failed) return
      if (!isLocalEditorDocument(webContents.getURL())) {
        recover()
        return
      }
      stop()
      if (!panel.isDestroyed()) this.revealLiveEditorNow(panel, onShown)
    }
    const onFailed = (
      _event: Electron.Event,
      code: number,
      _description: string,
      _url: string,
      isMainFrame: boolean,
    ): void => {
      if (isMainFrame && code !== ERR_ABORTED) recover()
    }
    const onNavigate = (
      _event: Electron.Event,
      url: string,
      status: number,
    ): void => {
      if (!isLocalEditorDocument(url) || status >= HTTP_ERROR_STATUS_MIN)
        recover()
    }
    webContents.on('did-finish-load', onLoaded)
    webContents.on('did-fail-load', onFailed)
    webContents.on('did-navigate', onNavigate)
    panel.on('closed', stop)
    this.cancelLiveEditorReveal = (): void => {
      stop()
      this.liveEditorNeedsReloadBeforeReveal = true
      if (!panel.isDestroyed()) panel.hide()
    }
  }

  /** Stops an in-flight load from revealing the editor after a hide or shutdown.
   * @returns True if the pending reveal was cancelled and its window hidden.
   * @example const hidden = this.cancelPendingLiveEditorReveal()
   */
  private cancelPendingLiveEditorReveal(): boolean {
    if (!this.cancelLiveEditorReveal) return false
    this.cancelLiveEditorReveal()
    this.loginHandoffPending = false
    return true
  }

  /** Installs main's durable-save handshake before any ordinary hide/close.
   * @example manager.setBeforeEditorHide(() => runtime.flush())
   */
  setBeforeEditorHide(flush: () => Promise<boolean>): void {
    this.beforeEditorHide = flush
  }

  /** Runs a callback whenever the bundled editor becomes visible, for example to refresh synced categories.
   * @example manager.setOnEditorShown(() => controller.retrySync())
   */
  setOnEditorShown(callback: () => void): void {
    this.onEditorShown = callback
  }

  /** Saves window bounds and awaits the writing save for ordinary native and MCP closes.
   * @example const hidden = await windowManager.closeLiveEditor()
   */
  async closeLiveEditor(): Promise<boolean> {
    this.saveWindowState()
    return this.hideLiveEditor()
  }

  /** Tells whether a dialog of LiveEditor, like Save to File, waits for an answer.
   * @example if (windowManager.isLiveEditorDialogOpen()) return
   */
  isLiveEditorDialogOpen(): boolean {
    return this.isLiveEditorSheetOpen
  }

  /** Saves the live draft before hiding; a failed save leaves recovery actions visible.
   * A window with an open dialog stays: hiding it would end the dialog like a pressed Save.
   * @returns True if the window was absent at the start or this request finished hiding it.
   * @example await windowManager.hideLiveEditor()
   */
  async hideLiveEditor(): Promise<boolean> {
    if (this.isLiveEditorSheetOpen) return false
    // Someone put it away on purpose, so coming back must not show it again.
    this.hiddenByAppSwitch = false
    const panel = this.liveEditorWindow
    if (!panel || panel.isDestroyed()) return true
    const request = ++this.hideRequest
    this.hidePending = true
    try {
      if (
        !(await this.beforeEditorHide()) ||
        request !== this.hideRequest ||
        panel.isDestroyed()
      )
        return false
      if (this.isLiveEditorSheetOpen) {
        // A dialog opened while the writing was saved. Typing stopped for this hide, so allow it again.
        this.hiddenByAppSwitch = false
        this.onEditorShown()
        return false
      }
      if (!this.cancelPendingLiveEditorReveal()) panel.hide()
      return true
    } finally {
      if (request === this.hideRequest) this.hidePending = false
    }
  }

  /**
   * Set LiveEditor opacity, clamped to [0.30, 1.00] and persisted to config.
   *
   * @param value - Desired opacity (out-of-band values are clamped silently).
   * @returns The clamped opacity and whether it was persisted and applied to a window.
   * @example windowManager.setLiveEditorOpacity(0.10).opacity // => 0.30
   */
  setLiveEditorOpacity(value: number): {
    opacity: number
    persisted: boolean
    applied: boolean
  } {
    const opacity = Math.max(0.3, Math.min(1, value))
    const panel = this.liveEditorWindow
    const applied = Boolean(panel && !panel.isDestroyed())
    if (applied) panel?.setOpacity(opacity)
    const persisted =
      this.configManager?.set('liveEditor.opacity', opacity) ?? false
    this.tellSettings()
    return { opacity, persisted, applied }
  }

  /** Lets an open Settings window read its values again, because ⋯ in LiveEditor changes some of them beside it.
   * @example this.tellSettings()
   */
  private tellSettings(): void {
    const settings = this.settingsWindow
    if (
      settings &&
      !settings.isDestroyed() &&
      settings.isVisible() &&
      isLocalSettingsDocument(settings.webContents.getURL())
    )
      typedSend(settings.webContents, 'settings-window-changed')
  }

  /** Read current LiveEditor opacity (live window value, else config, else 1). */
  getLiveEditorOpacity(): number {
    if (this.liveEditorWindow && !this.liveEditorWindow.isDestroyed()) {
      return this.liveEditorWindow.getOpacity()
    }
    // Coerce + clamp the persisted value: a hand-edited config or a stale
    // value from before the clamp was introduced could otherwise hand the
    // renderer something out of [0.30, 1.00].
    const raw = this.configManager?.get('liveEditor.opacity', 1) ?? 1
    const numeric = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(numeric)) return 1
    return Math.max(0.3, Math.min(1, numeric))
  }

  /** Get the LiveEditor BrowserWindow (or null if not yet created). */
  getLiveEditorWindow(): BrowserWindow | null {
    return this.liveEditorWindow
  }

  /** Whether the LiveEditor window currently exists (and is not destroyed). */
  hasLiveEditorWindow(): boolean {
    return Boolean(
      this.liveEditorWindow && !this.liveEditorWindow.isDestroyed(),
    )
  }

  /**
   * Surface the app from the tray / dock / notification click / deep link:
   * opens the bundled LiveEditor, which is always writable (no auth gate).
   * Shared chokepoint for every native-chrome caller that "restores the
   * app". Deliberately no `hasLoginWindow()` short-circuit — this is also the
   * retry path while a login handoff is pending.
   *
   * @example
   * // tray click / dock activate / notification click all call:
   * windowManager.restoreFromTray()
   */
  restoreFromTray(): void {
    this.showLiveEditor()
  }

  // ==========================================================================
  // Panel URLs and local startup
  // ==========================================================================

  /**
   * Build a panel's URL from the configured Dashboard origin. Single source of
   * truth shared by the create methods, the retries and the post-login reload.
   *
   * @param kind - Which panel.
   * @returns The fully-qualified panel URL.
   * @example
   * this.getPanelUrl('login')      // => 'https://corelive.app/login-shell'
   * this.getPanelUrl('liveEditor') // => 'corelive-editor://app/index.html'
   */
  private getPanelUrl(kind: 'login' | 'liveEditor'): string {
    const baseUrl = this.dashboardUrl || 'https://corelive.app'
    return kind === 'login' ? `${baseUrl}/login-shell` : LOCAL_EDITOR_URL
  }

  /**
   * Resolves the Dashboard origin for browser links, OAuth and preload arguments.
   * The origin comes from configuration and is available before a window opens.
   *
   * @returns The origin (scheme + host + port) of the configured Dashboard URL, or
   * the production origin when `dashboardUrl` is unset/unparseable.
   * @example
   * windowManager.getDashboardOrigin() // => 'http://localhost:4991' (dev)
   * windowManager.getDashboardOrigin() // => 'https://corelive.app'    (prod)
   */
  getDashboardOrigin(): string {
    const baseUrl = this.dashboardUrl || 'https://corelive.app'
    try {
      return new URL(baseUrl).origin
    } catch {
      return 'https://corelive.app'
    }
  }

  /** Opens the bundled editor on startup, including offline and signed-out states.
   * @example windowManager.openStartupPanel()
   */
  openStartupPanel(): void {
    this.showLiveEditor()
  }

  /** Returns the actual Settings window for native capability authorization.
   * @example const settings = windowManager.getSettingsWindow()
   */
  getSettingsWindow(): BrowserWindow | null {
    return this.settingsWindow
  }

  /** Returns the actual login window for main-frame authentication notifications.
   * @example const login = windowManager.getLoginWindow()
   */
  getLoginWindow(): BrowserWindow | null {
    return this.loginWindow
  }

  // ==========================================================================
  // Settings popover
  // ==========================================================================

  /**
   * Creates the settings window with security-first configuration.
   *
   * @returns The created settings window
   */
  createSettingsWindow(background = false): BrowserWindow {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      // A preparation timeout may have left a stale/failed remote document; retry that same window.
      if (background || this.settingsNeedsReload)
        this.reloadSettings(this.settingsWindow)
      if (!background) {
        this.settingsWindow.show()
        this.settingsWindow.focus()
      }
      return this.settingsWindow
    }

    log.info('🔧 Creating settings popover window...')

    const { width: windowWidth, height: windowHeight } =
      this.readSettingsPopoverSize()

    const { x, y } = this.calculateSettingsPopoverPosition(
      windowWidth,
      windowHeight,
    )

    // Resolve preload script path (built by electron-vite). It is packaged
    // inside `app.asar`, so resolve it relative to `__dirname`;
    // `process.resourcesPath` would miss it in production.
    const preloadPath = path.join(
      __dirname,
      '..',
      'preload',
      'preload-settings.cjs',
    )

    this.settingsWindow = new BrowserWindow({
      width: windowWidth,
      height: windowHeight,
      x,
      y,
      resizable: true,
      minWidth: SETTINGS_POPOVER_MIN_WIDTH_PX,
      minHeight: SETTINGS_POPOVER_MIN_HEIGHT_PX,
      maxWidth: SETTINGS_POPOVER_MAX_WIDTH_PX,
      maxHeight: SETTINGS_POPOVER_MAX_HEIGHT_PX,
      // It can stand over LiveEditor, whose look it changes.
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      // The red button of every other window closes this one too, with Command+W.
      titleBarStyle: 'hidden',
      trafficLightPosition: SETTINGS_BUTTONS_PLACE,
      vibrancy: 'popover',
      visualEffectState: 'active',
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: true,
      backgroundColor: '#00000000',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: preloadPath,
        webSecurity: true,
        allowRunningInsecureContent: false,
        // The bundled Settings document runs sandboxed like the editor (D5).
        sandbox: true,
        devTools: isDevToolsEnabled(
          this.isDev,
          this.configManager?.get('advanced.enableDevTools', false) ?? false,
          process.env,
        ),
      },
      show: false,
    })

    // Electron 45 leaves the green button on when only the option above says so.
    this.settingsWindow.setMaximizable(false)
    log.debug('🔧 Loading settings URL:', LOCAL_SETTINGS_URL)
    this.watchSettingsLoad(this.settingsWindow, background)
    this.reloadSettings(this.settingsWindow)

    // Show when ready
    this.settingsIsLoading = true
    this.settingsWindow.once('ready-to-show', () => {
      this.settingsIsLoading = false
      if (!background) this.settingsWindow?.show()
    })

    // Track when the user starts manually dragging a resize handle so the blur
    // handler below does not close the window mid-drag. `will-resize` fires
    // only for manual (user-initiated) resizes, NOT for programmatic setSize().
    // Failsafe: if no `resize` event follows within 500 ms (e.g. the user
    // clicked the handle but released without moving), the flag self-clears so
    // the window can still be blur-closed in that session.
    this.settingsWindow.on('will-resize', () => {
      this.settingsWindowIsResizing = true
      if (this.settingsResizeDebounceTimer) {
        clearTimeout(this.settingsResizeDebounceTimer)
      }
      this.settingsResizeDebounceTimer = setTimeout(() => {
        this.settingsWindowIsResizing = false
        this.settingsResizeDebounceTimer = null
      }, 500)
    })

    // Debounce-persist the new size and clear the resizing flag.
    this.settingsWindow.on('resize', () => {
      if (this.settingsPersistDebounceTimer) {
        clearTimeout(this.settingsPersistDebounceTimer)
      }
      const capturedWindow = this.settingsWindow
      this.settingsPersistDebounceTimer = setTimeout(() => {
        this.settingsWindowIsResizing = false
        this.settingsPersistDebounceTimer = null
        if (!capturedWindow || capturedWindow.isDestroyed()) return
        const [width, height] = capturedWindow.getSize()
        this.configManager?.update({
          'settingsPopover.width': width,
          'settingsPopover.height': height,
        })
      }, SETTINGS_POPOVER_RESIZE_DEBOUNCE_MS)
    })

    // A native hide ends this Settings visit. Occlusion or resize-related focus changes do not.
    const settings = this.settingsWindow
    settings.on('hide', () => {
      if (
        !settings.isDestroyed() &&
        isLocalSettingsDocument(settings.webContents.getURL())
      )
        typedSend(settings.webContents, 'settings-window-hidden')
    })

    // Auto-hide on blur (popover behavior). Skip while the user is dragging a
    // resize handle — the window losing focus mid-resize should not close it.
    // LiveEditor is no reason to go: there the writer looks at what a setting does.
    this.settingsWindow.on('blur', () => {
      if (this.settingsWindowIsResizing || this.settingsStaysOpen) return
      const hide = (): void => {
        if (!settings.isDestroyed()) settings.hide()
      }
      const panel = this.liveEditorWindow
      if (!panel || panel.isDestroyed() || !panel.isVisible()) return hide()
      // macOS gives the keyboard to the other window a moment after it took it from this one.
      setTimeout(() => {
        const isInLiveEditor = !panel.isDestroyed() && panel.isFocused()
        const isBack = !settings.isDestroyed() && settings.isFocused()
        // A resize or a step in another app can have begun since, or an agent opened it again.
        const isKept =
          this.settingsWindowIsResizing ||
          this.settingsStaysOpen ||
          this.openedBehind.has(settings)
        if (!isInLiveEditor && !isBack && !isKept) hide()
      }, FOCUS_CHANGE_MS)
    })
    // Closing puts it away. Its section and what was typed there stay for the next time.
    settings.on('close', (event) => {
      if (this.closingForQuit) return
      event.preventDefault()
      settings.hide()
    })
    // Someone who came back from another app is done there, so the next click outside hides it again.
    this.settingsWindow.on('focus', () => {
      this.noticeVisit(settings)
      this.settingsStaysOpen = false
    })

    // Cleanup on close
    this.settingsWindow.on('closed', () => {
      log.debug('🔧 Settings popover closed')
      // Cancel any pending timers and reset resize state.
      if (this.settingsResizeDebounceTimer) {
        clearTimeout(this.settingsResizeDebounceTimer)
        this.settingsResizeDebounceTimer = null
      }
      if (this.settingsPersistDebounceTimer) {
        clearTimeout(this.settingsPersistDebounceTimer)
        this.settingsPersistDebounceTimer = null
      }
      this.settingsWindowIsResizing = false
      this.settingsStaysOpen = false
      this.settingsNeedsReload = false
      this.settingsWindow = null
    })

    // Make the popover follow the active macOS Space so Settings always opens
    // on the CURRENT desktop. Without this, the window stays bound to the Space
    // it was last shown on, and reopening it after switching desktops yanks the
    // user over to that old Space (the reported "opens on another desktop" bug).
    // Unlike the LiveEditor panel (opt-in via config), this is transient tray
    // chrome that must ALWAYS follow the active Space, so `true` is hardcoded.
    this.applyVisibleOnAllWorkspaces(this.settingsWindow, true)

    return this.settingsWindow
  }

  /**
   * Leaves Settings on the screen while the writer does something in another app.
   *
   * Settings hides at every click outside. "Show extension folder" calls this, because the steps
   * after it are done in Chrome. The next time Settings has the focus, it hides as before.
   * @example windowManager.keepSettingsOpen()
   */
  keepSettingsOpen(): void {
    this.settingsStaysOpen = true
  }

  /** Puts Settings away, for the Escape key and before the login window. Its section and its edits stay for the next time.
   * @example windowManager.hideSettings()
   */
  hideSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed())
      this.settingsWindow.hide()
  }

  /**
   * Opens or focuses the settings window.
   * Creates the window if it doesn't exist.
   */
  openSettings(): void {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.comeToFront(this.settingsWindow)
      // Whoever moved it meant that place, as long as it is open.
      if (!this.settingsWindow.isVisible())
        this.placeSettings(this.settingsWindow)
      this.settingsWindow.show()
      this.settingsWindow.focus()
      if (this.settingsNeedsReload) this.reloadSettings(this.settingsWindow)
    } else {
      this.createSettingsWindow()
    }
  }

  /**
   * Opens Settings for an agent, behind the window in use. An open one stays as it is. One that the person
   * opens while it still loads comes to the front for them.
   * @returns What happened to the window. `already-open` also means that the person is opening it.
   * @example windowManager.openSettingsBehind() // => 'opened'
   */
  openSettingsBehind(): WindowForAgent {
    const settings = this.settingsWindow
    if (!settings || settings.isDestroyed()) {
      const created = this.createSettingsWindow(true)
      this.openedBehind.add(created)
      created.once('ready-to-show', () => {
        // A page that could not load stays away. The next opening loads it again.
        if (this.openedBehind.has(created) && !this.settingsNeedsReload)
          this.showForAgent(created)
      })
      return 'opening'
    }
    if (settings.isVisible()) {
      if (this.settingsNeedsReload) this.reloadSettings(settings)
      return 'already-open'
    }
    if (this.settingsIsLoading)
      return this.openedBehind.has(settings) ? 'opening' : 'already-open'
    this.placeSettings(settings)
    this.showForAgent(settings)
    if (this.settingsNeedsReload) this.reloadSettings(settings)
    return 'opened'
  }

  /** Puts Settings beside the icon in the menu bar again, before it opens.
   * @example this.placeSettings(settings)
   */
  private placeSettings(settings: BrowserWindow): void {
    const { width, height } = settings.getBounds()
    const { x, y } = this.calculateSettingsPopoverPosition(width, height)
    settings.setPosition(x, y)
  }

  /** Reloads the bundled Settings document after a load failure or explicit retry.
   * @example this.reloadSettings(settings)
   */
  private reloadSettings(settings: BrowserWindow): void {
    void Promise.resolve(settings.loadURL(LOCAL_SETTINGS_URL)).catch(
      () => undefined,
    )
  }

  /** Keeps hidden preparation failures quiet while giving a visible Settings window Retry/Close.
   * @example this.watchSettingsLoad(settings, true)
   */
  private watchSettingsLoad(
    settings: BrowserWindow,
    background: boolean,
  ): void {
    let failed = false
    const fail = (httpStatus?: number): void => {
      failed = true
      this.settingsNeedsReload = true
      this.settingsIsLoading = false
      if (background && !settings.isVisible()) return
      this.recoverPanelFromLoadFailure(settings, {
        localEditor: true,
        localName: 'Settings',
        retry: () => this.reloadSettings(settings),
        dismiss: () => settings.hide(),
        parent: settings,
        httpStatus,
      })
    }
    settings.webContents.on('did-start-loading', () => {
      failed = false
    })
    settings.webContents.on(
      'did-fail-load',
      (_event, code, _description, _url, mainFrame) => {
        if (mainFrame && code !== ERR_ABORTED) fail()
      },
    )
    settings.webContents.on('did-navigate', (_event, url, status) => {
      if (!isLocalSettingsDocument(url) || status >= HTTP_ERROR_STATUS_MIN)
        fail()
    })
    settings.webContents.on('did-finish-load', () => {
      // A finished load of any other document must not clear the failure (EA16).
      if (!isLocalSettingsDocument(settings.webContents.getURL())) fail()
      if (failed) return
      this.settingsNeedsReload = false
      this.loadRecovery.delete(settings)
    })
    settings.webContents.on('render-process-gone', () => {
      this.settingsNeedsReload = true
      // Its first page is never drawn now, so the next opening must not wait for it.
      this.settingsIsLoading = false
    })
  }

  /**
   * Resets the Settings popover to default size and re-anchors it to the tray.
   * Called by the "Restore default size" IPC handler. Persists the reset so the
   * next open also uses default dimensions.
   * @example const { persisted } = windowManager.resetSettingsPopoverSize()
   */
  resetSettingsPopoverSize(): { persisted: boolean; applied: boolean } {
    const persisted =
      this.configManager?.update({
        'settingsPopover.width': SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
        'settingsPopover.height': SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
      }) ?? false

    const win = this.settingsWindow
    if (!win || win.isDestroyed()) return { persisted, applied: false }

    const { x, y } = this.calculateSettingsPopoverPosition(
      SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
      SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
    )
    win.setBounds({
      x,
      y,
      width: SETTINGS_POPOVER_DEFAULT_WIDTH_PX,
      height: SETTINGS_POPOVER_DEFAULT_HEIGHT_PX,
    })
    return { persisted, applied: true }
  }

  /** Allows native updater close events after main has durably drained writing.
   * macOS closes windows before before-quit during installation, so main's prepareForQuit calls this first.
   * @example windowManager.allowWindowCloseForQuit()
   */
  allowWindowCloseForQuit(): void {
    this.closingForQuit = true
  }

  /** Saves window state and cancels pending reveals before app shutdown closes every window.
   * @returns Nothing.
   * @example
   * windowManager.cleanup()
   */
  cleanup(): void {
    this.allowWindowCloseForQuit()
    this.saveWindowState()

    // Shutdown must detach load listeners before late navigation can reveal
    // LiveEditor or open the login window.
    this.cancelPendingLiveEditorReveal()

    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.close()
    }

    if (this.liveEditorWindow && !this.liveEditorWindow.isDestroyed()) {
      this.liveEditorWindow.close()
    }

    if (this.loginWindow && !this.loginWindow.isDestroyed()) {
      this.loginWindow.close()
    }
  }
}
