/**
 * @fileoverview Global type declarations for Electron API exposed via contextBridge.
 *
 * This file augments the global Window interface to include the electronAPI
 * object that is exposed by the preload script. These types are available
 * in both Electron renderer process and can be shared with the Next.js app.
 *
 * @module electron/types/electron-api
 */

import type { AppPlaceAPI } from './app-place'
import type { AppUpdateAPI } from './app-update'
import type { HelpArticle } from './constants'
import type { ConfigSection, UpdaterStatus, IPCResponse } from './ipc'
import type { OfflineEditorAPI, SettingsWindowAPI } from './offline-editor-api'

/**
 * Electron API exposed to renderer via contextBridge.
 *
 * All methods are async as they communicate with the main process via IPC.
 * Error handling is built into each method - they log errors and return
 * sensible defaults rather than throwing.
 */
/** Canonical user payload accepted by native authentication factories. */
export interface ElectronUserData {
  clerkId: string
  [key: string]: unknown
}

/** Sanitized OAuth event data retains unknown optional provider fields. */
export interface OAuthCallbackData {
  [key: string]: unknown
}

/** Authentication bridge shared by every preload and renderer consumer. */
export interface AuthBridge {
  getUser: () => Promise<IPCResponse<'auth-get-user'>>
  setUser: (user: ElectronUserData) => Promise<IPCResponse<'auth-set-user'>>
  logout: () => Promise<boolean>
  /** Expiry pauses background sync without locking locally prepared writing. */
  sessionUnavailable?: () => Promise<void>
  isAuthenticated: () => Promise<boolean>
  syncFromWeb: (authData: ElectronUserData) => Promise<boolean>
}

/** OAuth bridge includes the native factory's explicit transport-failure shape. */
export interface OAuthBridge {
  start: (provider: string) => Promise<IPCResponse<'oauth-start'>>
  getSupportedProviders: () => Promise<string[]>
  cancel: (state?: string | null) => Promise<boolean>
  onError: (callback: (data: OAuthCallbackData) => void) => () => void
  onSignInToken: (
    callback: (data: { token: string; provider: string }) => void,
  ) => () => void
  getPendingToken: () => Promise<IPCResponse<'oauth-get-pending-token'>>
  clearPendingToken: () => Promise<boolean>
}

/** Configuration management bridge (config.json through main). */
export interface ElectronConfigAPI {
  /** Get config value by path */
  get: <T = unknown>(path: string, defaultValue?: T) => Promise<T>
  /** Set config value by path */
  set: <T = unknown>(path: string, value: T) => Promise<boolean>
  /** Get all config values */
  getAll: () => Promise<Record<string, unknown>>
  /** Get config section */
  getSection: (
    section: ConfigSection,
  ) => Promise<Record<string, unknown> | null>
  /** Update multiple config values */
  update: (updates: Record<string, unknown>) => Promise<boolean>
  /** Reset all config to defaults */
  reset: () => Promise<void>
  /** Reset config section to defaults */
  resetSection: (section: ConfigSection) => Promise<void>
  /** Validate config values */
  validate: () => Promise<{ isValid: boolean; errors: string[] }>
  /** Export config — main process shows a save dialog; no path from renderer */
  export: () => Promise<boolean>
  /** Import config — main process shows an open dialog; no path from renderer */
  import: () => Promise<boolean>
  /** Create config backup */
  backup: () => Promise<string | null>
  /** Get config file paths */
  getPaths: () => Promise<{
    config: string
    windowState: string
    directory: string
  }>
  /** Open config.json in the default application (path resolved in main process) */
  open: () => Promise<boolean>
  /** Save config to file (no-op - config auto-persists on modification) */
  save?: () => Promise<boolean>
  /** Load config from file (async via IPC) */
  load?: () => Promise<Record<string, unknown>>
}

/** LiveEditor panel booleans (legacy wire name `floatingPanels` is frozen in installed preloads). */
export interface ElectronPanelsAPI {
  /** Read whether LiveEditor follows macOS Spaces. */
  getVisibleOnAllWorkspaces: () => Promise<boolean>
  /** Persist and apply whether LiveEditor follows macOS Spaces. */
  setVisibleOnAllWorkspaces: (enabled: boolean) => Promise<boolean>
  /** Read LiveEditor's always-on-top setting (config-backed, default off). */
  getLiveEditorAlwaysOnTop: () => Promise<boolean>
  /** Persist and apply LiveEditor's always-on-top setting. */
  setLiveEditorAlwaysOnTop: (enabled: boolean) => Promise<boolean>
  /** Read whether LiveEditor hides when another app becomes active (default off). */
  getLiveEditorHideOnAppSwitch: () => Promise<boolean>
  /** Persist whether LiveEditor hides when another app becomes active. */
  setLiveEditorHideOnAppSwitch: (enabled: boolean) => Promise<boolean>
  /** @deprecated Pre-rename installed preload method; use `getLiveEditorAlwaysOnTop`. */
  getBrainDumpAlwaysOnTop?: () => Promise<boolean>
  /** @deprecated Pre-rename installed preload method; use `setLiveEditorAlwaysOnTop`. */
  setBrainDumpAlwaysOnTop?: (enabled: boolean) => Promise<boolean>
}

/** Auto-updater controls. */
export interface ElectronUpdaterAPI {
  /** Check for updates */
  checkForUpdates: () => Promise<boolean>
  /** Start the download of the version that the person saw */
  download: (version: string) => Promise<boolean>
  /** Quit and install update */
  quitAndInstall: () => Promise<boolean>
  /** Get current update status */
  getStatus: () => Promise<UpdaterStatus>
}

/** Electron-specific app behavior (dock, menu bar, login item). */
export interface ElectronSettingsAPI {
  /**
   * Set whether the app icon should be hidden from the dock (macOS).
   * @param hide - true to hide from dock, false to show
   * @returns Promise resolving to success status
   */
  setHideAppIcon: (hide: boolean) => Promise<boolean>
  /**
   * Set whether the app should show in the menu bar.
   * @param show - true to show in menu bar, false to hide
   * @returns Promise resolving to success status
   */
  setShowInMenuBar: (show: boolean) => Promise<boolean>
  /**
   * Set whether the app should start at system login.
   * @param enable - true to enable start at login, false to disable
   * @returns Promise resolving to success status
   */
  setStartAtLogin: (enable: boolean) => Promise<boolean>
  /**
   * Read the current OS login-item settings.
   * @returns Promise resolving to the login-item state
   */
  getLoginItemSettings: () => Promise<
    IPCResponse<'settings:getLoginItemSettings'>
  >
  /**
   * Resets the Settings popover window to default size (740×680) and
   * re-anchors it to the tray icon.
   * @returns Promise resolving to true on success, false on IPC failure.
   */
  resetPopoverSize: () => Promise<boolean>
  /**
   * Remembers the open section of Settings until CoreLive quits, so that a new window starts there.
   * @param section - The section that was opened, or null to only ask.
   * @returns Promise resolving to the remembered section, or null before the first one.
   */
  lastSection: (section: string | null) => Promise<string | null>
  /** Opens the documentation of CoreLive in the browser, like Help ▸ Documentation.
   * @param article - The article that it opens with, or null for the first page.
   */
  openDocumentation: (article: HelpArticle | null) => Promise<void>
  /** Puts the Settings window away. */
  close: () => Promise<void>
  /**
   * Read whether the CoreLive extension for Chrome may reach this app.
   * @returns Promise resolving to true when Chrome's file for CoreLive exists
   */
  getChromeExtension: () => Promise<boolean>
  /**
   * Let the CoreLive extension for Chrome reach this app, or stop it.
   * @param enabled - true to allow, false to stop
   * @returns Promise resolving to false when the change could not be saved
   */
  setChromeExtension: (enabled: boolean) => Promise<boolean>
  /**
   * Show the extension's files in Finder.
   * @returns Promise resolving to false in a development run, which has none
   */
  showChromeExtensionFolder: () => Promise<boolean>
}

export interface ElectronAPI {
  /**
   * Authentication operations.
   */
  auth: AuthBridge

  /** OAuth methods share their exact return and callback shapes with the preload factory. */
  oauth: OAuthBridge

  /**
   * Configuration management.
   */
  config: ElectronConfigAPI

  /**
   * Shared settings for the LiveEditor panel.
   *
   * `floatingPanels` is the legacy wire name — frozen preloads in installed
   * builds expose it under this key; do not rename.
   */
  floatingPanels?: ElectronPanelsAPI

  /**
   * App operations.
   */
  app: {
    /** Get app version */
    getVersion: () => Promise<string>
    /** Quit app */
    quit: () => Promise<void>
  }

  /**
   * Auto-updater operations.
   */
  updater: ElectronUpdaterAPI

  /**
   * Electron-specific settings management.
   * Controls app behavior like dock visibility and startup settings.
   */
  settings?: ElectronSettingsAPI

  /**
   * LiveEditor Note window configuration from the Settings window's UI.
   *
   * Mirrors the `LiveEditorAPI` exposed inside the LiveEditor window itself
   * (`preload-offline-editor.ts`), but only includes the surface a settings page
   * needs. All methods log + return safe defaults on failure rather than
   * throwing.
   */
  liveEditor?: LiveEditorSettingsAPI
  /**
   * Legacy alias of {@link ElectronAPI.liveEditor} for pre-rename installed preloads.
   * @deprecated Use `liveEditor`.
   */
  brainDump?: LiveEditorSettingsAPI
}

/** LiveEditor configuration controls exposed to the Settings window's renderer. */
export interface LiveEditorSettingsAPI {
  /** Open the LiveEditor window (additive — only shows, never hides). */
  show: () => Promise<void>
  /** Read current opacity (already clamped to [0.30, 1.00]). */
  getOpacity: () => Promise<number>
  /** Persist + apply opacity; returns the clamped value the main applied. */
  setOpacity: (value: number) => Promise<number>
  /** Read the global accelerator (empty string when disabled). */
  getShortcut: () => Promise<string>
  /** Persist + register the global accelerator. */
  setShortcut: (accelerator: string) => Promise<boolean>
  /** Read the optional second accelerator; callers must feature-detect for preload skew. */
  getShortcutSecondary?: () => Promise<string>
  /** Persist + register the optional second accelerator. */
  setShortcutSecondary?: (accelerator: string) => Promise<boolean>
}

/**
 * Electron environment information exposed via preload.
 */
export interface ElectronEnv {
  /** Whether running in Electron */
  isElectron: true
  /** Platform identifier */
  platform: NodeJS.Platform
}

/**
 * LiveEditor API exposed via contextBridge in preload-offline-editor.ts.
 *
 * Provides:
 * - `workspace.*` — the offline editor's durable workspace commands
 * - `place.*` — where the app runs, and the move to the Applications folder
 * - `update.*` — a newer version, its download and the restart
 * - `window.*` — frameless panel controls (close/opacity/bounds)
 * - `spaces.*` — macOS Spaces tracking for the panel
 */
export interface LiveEditorAPI {
  workspace?: OfflineEditorAPI
  place: AppPlaceAPI
  update: AppUpdateAPI
  /** How the Mac writes hours: with AM and PM, or from 0 to 23. */
  hourCycle?: 'h12' | 'h23'
  window: {
    /** Hide the LiveEditor window (kept in memory for fast re-show). */
    close: () => Promise<void>
    /**
     * Set window opacity. Main process clamps to [0.30, 1.00].
     */
    setOpacity: (value: number) => Promise<void>
    /** Get current window opacity (already clamped). */
    getOpacity: () => Promise<number>
    /** The accelerator that shows and hides LiveEditor, or an empty string without one. */
    getShortcut: () => Promise<string>
    /** Get current window bounds, or null if window is gone. */
    getBounds: () => Promise<{
      x: number
      y: number
      width: number
      height: number
    } | null>
    /** Set window bounds (also persisted via WindowStateManager). */
    setBounds: (bounds: {
      x: number
      y: number
      width: number
      height: number
    }) => Promise<void>
  }
  spaces: {
    /** Read whether LiveEditor follows macOS Spaces. */
    getVisibleOnAllWorkspaces: () => Promise<boolean>
    /** Persist and apply whether LiveEditor follows macOS Spaces. */
    setVisibleOnAllWorkspaces: (enabled: boolean) => Promise<boolean>
  }
}

/**
 * LiveEditor environment information exposed via preload-offline-editor.ts.
 */
export interface LiveEditorEnv {
  /** Whether running in Electron */
  isElectron: boolean
  /** Whether this is the LiveEditor Note window */
  isLiveEditor: boolean
  /** Platform identifier */
  platform: string
}

// ============================================================================
// Global Window Augmentation
// ============================================================================

declare global {
  interface Window {
    /**
     * Electron API exposed via contextBridge.
     * Only available when running in Electron environment.
     */
    electronAPI?: ElectronAPI

    /**
     * Electron environment information.
     * Only available when running in Electron environment.
     */
    electronEnv?: ElectronEnv

    /**
     * LiveEditor API exposed via contextBridge.
     * Only available when running in the LiveEditor window.
     */
    liveEditorAPI?: LiveEditorAPI

    /**
     * Named capabilities of the bundled Settings window (`preload-settings.ts`).
     * Only available in `corelive-editor://app/settings.html`.
     */
    settingsAPI?: SettingsWindowAPI

    /**
     * LiveEditor environment information.
     * Only available when running in the LiveEditor window.
     */
    liveEditorEnv?: LiveEditorEnv
  }
}

export {}
