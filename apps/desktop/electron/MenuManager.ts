/**
 * @fileoverview Application Menu Manager for Electron
 *
 * Manages the native application menu bar that appears at the top of the screen
 * (macOS) or window (Windows/Linux).
 *
 * @module electron/MenuManager
 */

import { DOCUMENTATION_URL } from '@corelive/desktop-contract/constants'
import { EDITOR_KEYS } from '@corelive/desktop-contract/editor-keys'
import {
  RELEASE_STAGE_NOTE,
  withStage,
} from '@corelive/desktop-contract/release-stage'
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions, MessageBoxOptions } from 'electron'

import type { AutoUpdater } from './AutoUpdater'
import type { ConfigManager } from './ConfigManager'
import { WEBSITE_URL } from './constants'
import { log } from './logger'
import { formatNativeBindingForDisplay } from './nativeBinding'
import type { NoteFiles } from './offline/NoteFiles'
import type { WindowManager } from './WindowManager'

/** What a Mac calls the keys of an Electron accelerator. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  CmdOrCtrl: 'Command',
  CommandOrControl: 'Command',
  Ctrl: 'Control',
  Alt: 'Option',
  '-': 'Minus',
}

/** Makes a menu item that only a development run has, so the help for people does not name it.
 * @example developerItem('Reload', 'CmdOrCtrl+R', 'reload')
 */
const developerItem = (
  label: string,
  accelerator: string,
  role: MenuItemConstructorOptions['role'],
): MenuItemConstructorOptions => ({ label, accelerator, role })

// ============================================================================
// Menu Manager Class
// ============================================================================

/**
 * Manages application menu creation and updates.
 */
export class MenuManager {
  /** Window manager reference */
  private windowManager: WindowManager | null

  /** Holds the keys that the person can change; {@link listShortcuts} reads them. */
  private _configManager: ConfigManager | null

  /** Platform is macOS */
  private isMac: boolean

  /** The newer version that {@link showUpdate} brought in, or null. */
  private updateVersion: string | null = null

  constructor(
    /** Waits while CoreLive still starts; null where it cannot update itself. */
    private readonly getUpdater: () => Promise<Pick<
      AutoUpdater,
      'manualCheckForUpdates'
    > | null> = async () => null,
    private readonly getNoteFiles: () => Pick<
      NoteFiles,
      'open' | 'save' | 'saveAs'
    > | null = () => null,
    private readonly openYear: () => void = () => undefined,
    /** Asks for the move to the Applications folder; false when CoreLive is there already. */
    private readonly offerMove: () => boolean = () => false,
    private readonly openDetails: () => void = () => undefined,
    /** Opens Settings ▸ General, which has the answer of a check and the buttons of an update. */
    private readonly openUpdates: () => void = () => undefined,
    /** Finishes the line with the caret in LiveEditor. */
    private readonly finishLine: () => void = () => undefined,
  ) {
    this.windowManager = null
    this._configManager = null
    this.isMac = process.platform === 'darwin'
  }

  /**
   * Initializes the menu manager with required dependencies. There is no main
   * window to pass — it was retired in T18; View & Window menu items are
   * Electron roles that target the focused window instead, and New Task opens
   * the browser, so the menu needs no main-window reference to build correctly.
   *
   * @param windowManager - For window-related menu actions
   * @param configManager - Provides configuration-backed menu actions
   */
  initialize(windowManager: WindowManager, configManager: ConfigManager): void {
    log.debug('[MenuManager] initialize() called with:', {
      hasWindowManager: !!windowManager,
      hasConfigManager: !!configManager,
    })

    this.windowManager = windowManager
    this._configManager = configManager

    log.info('[MenuManager] Creating application menu...')
    try {
      this.createApplicationMenu()
      log.info('[MenuManager] Application menu created successfully')
    } catch (error) {
      console.error('[MenuManager] Failed to create application menu:', error)
      throw error
    }
  }

  /**
   * Creates and sets the application menu.
   */
  createApplicationMenu(): void {
    log.debug('[MenuManager] Building menu template...')
    const template = this.buildMenuTemplate()
    log.debug(
      '[MenuManager] Menu template built, creating menu from template...',
    )
    const menu = Menu.buildFromTemplate(template)
    log.debug('[MenuManager] Setting application menu...')
    Menu.setApplicationMenu(menu)
    log.info('[MenuManager] Application menu set successfully')
  }

  /** Names a newer version in the app menu, for a person without an open LiveEditor. Main calls it when one was found.
   * @example menuManager.showUpdate('0.38.0') // => "Update to CoreLive 0.38.0 Alpha..."
   */
  showUpdate(version: string | null): void {
    if (version === this.updateVersion) return
    this.updateVersion = version
    this.createApplicationMenu()
  }

  /**
   * Builds the complete menu template based on platform.
   *
   * @returns Menu template array
   */
  buildMenuTemplate(): MenuItemConstructorOptions[] {
    const template: MenuItemConstructorOptions[] = []

    if (this.isMac) {
      template.push(this.createAppMenu())
    }

    template.push(this.createFileMenu())
    template.push(this.createEditMenu())
    template.push(this.createViewMenu())
    template.push(this.createWindowMenu())
    template.push(this.createHelpMenu())

    return template
  }

  /**
   * Creates macOS-specific app menu.
   */
  createAppMenu(): MenuItemConstructorOptions {
    return {
      label: app.getName(),
      submenu: [
        {
          label: `About ${app.getName()}`,
          click: (): void => this.showAboutDialog(),
        },
        { type: 'separator' },
        {
          label: 'Settings...',
          accelerator: 'Command+,',
          click: (): void => this.openSettings(),
        },
        this.updateVersion === null
          ? {
              label: 'Check for Updates...',
              click: async (): Promise<void> => this.checkForUpdates(),
            }
          : {
              label: `Update to CoreLive ${withStage(this.updateVersion)}...`,
              click: (): void => this.openUpdates(),
            },
        { type: 'separator' },
        {
          label: 'Services',
          role: 'services',
          submenu: [],
        },
        { type: 'separator' },
        {
          label: `Hide ${app.getName()}`,
          accelerator: 'Command+H',
          role: 'hide',
        },
        {
          label: 'Hide Others',
          // Empty on purpose: without the key Electron adds this role's own shortcut, Option+Command+H.
          accelerator: '',
          role: 'hideOthers',
        },
        {
          label: 'Show All',
          role: 'unhide',
        },
        { type: 'separator' },
        {
          label: `Quit ${app.getName()}`,
          accelerator: 'Command+Q',
          click: (): void => app.quit(),
        },
      ],
    }
  }

  /**
   * Create File menu.
   */
  createFileMenu(): MenuItemConstructorOptions {
    return {
      label: 'File',
      submenu: [
        {
          label: 'New Line',
          click: (): void => this.createNewTask(),
        },
        { type: 'separator' },
        {
          label: 'Open File…',
          accelerator: 'CmdOrCtrl+O',
          click: (): void => this.runFileAction('open'),
        },
        {
          label: 'Save to File',
          accelerator: 'CmdOrCtrl+S',
          click: (): void => this.runFileAction('save'),
        },
        {
          label: 'Save to File As…',
          accelerator: 'Shift+CmdOrCtrl+S',
          click: (): void => this.runFileAction('saveAs'),
        },
      ],
    }
  }

  /**
   * Create Edit menu.
   */
  createEditMenu(): MenuItemConstructorOptions {
    return {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', role: 'redo' },
        { type: 'separator' },
        {
          label: 'Finish the Line',
          // LiveEditor hears the key first and keeps it, so the menu only answers the pointer.
          accelerator: 'CmdOrCtrl+Return',
          click: (): void => this.finishLine(),
        },
        { type: 'separator' },
        { label: 'Cut', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: 'Copy', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: 'Paste', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
      ],
    }
  }

  /**
   * Create View menu.
   */
  createViewMenu(): MenuItemConstructorOptions {
    // Standard view chrome uses Electron roles so each item targets whatever
    // window is focused (login, LiveEditor or Settings) — no main-window
    // reference needed, so these stay correct after main retirement. Explicit
    // accelerators are kept so the bindings don't shift from the previous build.
    const submenu: MenuItemConstructorOptions[] = [
      {
        label: 'Your Year',
        accelerator: 'CmdOrCtrl+Y',
        click: (): void => this.openYear(),
      },
      {
        label: 'Details',
        accelerator: 'CmdOrCtrl+D',
        click: (): void => this.openDetails(),
      },
      { type: 'separator' },
      // For work on CoreLive itself. The app that people install has no use for them.
      ...(app.isPackaged
        ? []
        : [
            developerItem('Reload', 'CmdOrCtrl+R', 'reload'),
            developerItem('Force Reload', 'CmdOrCtrl+Shift+R', 'forceReload'),
            developerItem(
              'Toggle Developer Tools',
              this.isMac ? 'Alt+Command+I' : 'Ctrl+Shift+I',
              'toggleDevTools',
            ),
            { type: 'separator' as const },
          ]),
      { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', role: 'resetZoom' },
      { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', role: 'zoomIn' },
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', role: 'zoomOut' },
      { type: 'separator' },
      {
        label: 'Toggle Fullscreen',
        accelerator: this.isMac ? 'Ctrl+Command+F' : 'F11',
        role: 'togglefullscreen',
      },
    ]

    return {
      label: 'View',
      submenu,
    }
  }

  /**
   * Creates the Window menu for window management.
   *
   * Adds a "Show or Hide LiveEditor" entry that toggles the frameless panel via
   * WindowManager; the global accelerator is owned by ShortcutManager.
   */
  createWindowMenu(): MenuItemConstructorOptions {
    // Minimize/Close are Electron roles so they act on the focused window — they
    // work for login/LiveEditor/Settings, not just a main window that may not exist.
    const submenu: MenuItemConstructorOptions[] = [
      { label: 'Minimize', accelerator: 'CmdOrCtrl+M', role: 'minimize' },
      { label: 'Close', accelerator: 'CmdOrCtrl+W', role: 'close' },
      { type: 'separator' },
      {
        label: 'Show or Hide LiveEditor',
        click: (): void => this.toggleLiveEditor(),
      },
    ]

    if (this.isMac) {
      submenu.push(
        { type: 'separator' },
        {
          label: 'Bring All to Front',
          role: 'front',
        },
      )
    }

    return {
      label: 'Window',
      submenu,
    }
  }

  /**
   * Creates the Help menu for user assistance.
   */
  createHelpMenu(): MenuItemConstructorOptions {
    const submenu: MenuItemConstructorOptions[] = [
      {
        label: 'Learn More',
        click: (): void => {
          shell.openExternal(WEBSITE_URL)
        },
      },
      {
        label: 'Documentation',
        click: (): void => {
          shell.openExternal(DOCUMENTATION_URL)
        },
      },
      {
        label: 'Report Issue',
        click: (): void => {
          shell.openExternal('https://github.com/laststance/corelive/issues')
        },
      },
      { type: 'separator' },
      {
        label: 'Keyboard Shortcuts',
        accelerator: 'CmdOrCtrl+/',
        click: (): void => this.showKeyboardShortcuts(),
      },
    ]

    return {
      label: 'Help',
      submenu,
    }
  }

  // Menu action handlers

  /**
   * Shows the desktop LiveEditor panel — the File ▸ New Line item. The panel
   * is the only task-writing surface (the web LiveEditor was deleted in #215),
   * and {@link WindowManager.showLiveEditor} creates it, reveals it when hidden
   * or keeps it visible and focused when already open (never toggles it hidden).
   * Signed out, the panel shows its own prepare/sign-in scene.
   * @returns Nothing; logs and no-ops if the WindowManager is absent.
   * @example
   * this.createNewTask() // shows the LiveEditor panel
   */
  createNewTask(): void {
    if (!this.windowManager) {
      log.warn('[MenuManager] windowManager unavailable; cannot open New Task')
      return
    }
    this.windowManager.showLiveEditor()
  }

  /** Runs one File menu action on the selected note. It does nothing before the workspace exists.
   * @example this.runFileAction('save')
   */
  private runFileAction(action: 'open' | 'save' | 'saveAs'): void {
    void this.getNoteFiles()
      ?.[action]()
      .catch((error: unknown) => {
        log.error('[MenuManager] File action failed:', error)
      })
  }

  /** Toggle the LiveEditor Note window via WindowManager. */
  toggleLiveEditor(): void {
    log.debug('[MenuManager] toggleLiveEditor() called')

    if (this.windowManager) {
      this.windowManager.toggleLiveEditor()
    } else {
      console.error('[MenuManager] windowManager is not available!')
    }
  }

  /** Opens the native Settings popover when the app menu or legacy menu bridge requests it.
   * @returns Nothing; the WindowManager owns the popover lifecycle.
   * @example
   * menuManager.openSettings()
   */
  openSettings(): void {
    log.debug('📋 [MenuManager] openSettings() called')

    // Open the dedicated Settings window
    if (this.windowManager) {
      log.debug('📋 [MenuManager] Opening Settings window via windowManager')
      this.windowManager.openSettings()
    } else {
      log.warn(
        '📋 [MenuManager] windowManager not available; cannot open Settings',
      )
    }
  }

  /** Looks for an update when somebody chose it in the menu.
   * The answer stands in Settings ▸ General: a dialog could come seconds later, over somebody who writes again.
   * @returns Resolves after the check.
   * @example await menuManager.checkForUpdates()
   */
  async checkForUpdates(): Promise<void> {
    // From the DMG or from Downloads, CoreLive could not install what it finds.
    if (this.offerMove()) return
    this.openUpdates()
    try {
      await (await this.getUpdater())?.manualCheckForUpdates()
    } catch (error) {
      log.error('Failed to check for updates:', error)
    }
  }

  /**
   * Shows a menu-triggered message box anchored to the focused window, or
   * parentless when none is up — companion-mode menu dialogs (About, Keyboard
   * Shortcuts, update-check failure) must surface even with no main window.
   * @param options - Electron message-box options (type/title/message/detail/buttons).
   * @returns Nothing; fire-and-forget — the dismissed-button result is unused.
   * @example
   * this.showMenuMessageBox({ type: 'info', message: 'About', buttons: ['OK'] })
   */
  private showMenuMessageBox(
    options: MessageBoxOptions,
    hostWindow?: BrowserWindow,
  ): void {
    // A supplied host makes the dialog a sheet; a parentless message box runs a
    // nested modal loop on macOS and freezes MCP bridge replies until dismissed.
    const parent =
      hostWindow && !hostWindow.isDestroyed()
        ? hostWindow
        : BrowserWindow.getFocusedWindow()
    if (parent) {
      dialog.showMessageBox(parent, options)
    } else {
      dialog.showMessageBox(options)
    }
  }

  showAboutDialog(hostWindow?: BrowserWindow): void {
    this.showMenuMessageBox(
      {
        type: 'info',
        title: `About ${app.getName()}`,
        message: `${app.getName()} ${withStage(app.getVersion())}`,
        detail: [
          'Write tasks in LiveEditor, check them off, and see every finished line on your Activity Heatmap.',
          RELEASE_STAGE_NOTE,
          `Built with:\n• Electron ${process.versions.electron}\n• Node.js ${process.versions.node}\n• Next.js & React`,
          'Copyright © 2025 CoreLive',
        ]
          .filter(Boolean)
          .join('\n\n'),
        buttons: ['OK'],
        defaultId: 0,
      },
      hostWindow,
    )
  }

  /**
   * Lists the keys that work now: those of LiveEditor as ⋯ shows them, then the other ones of the menu.
   * The ones that a person can change are read from their source, so no line names a key that does nothing.
   * @returns One line for each key, such as `Command + Return: Finish the line`.
   * @example this.listShortcuts() // => ['Command + Return: Finish the line', …]
   */
  private listShortcuts(): string[] {
    const own = [
      { label: 'Show or Hide LiveEditor', key: 'toggleLiveEditor' },
      { label: 'Show or Hide LiveEditor', key: 'toggleLiveEditorSecondary' },
      { label: 'New Line', key: 'newTask' },
    ].map(({ label, key }) => ({
      label,
      accelerator: this._configManager?.get<string>(`shortcuts.${key}`, ''),
    }))
    const known = new Set<unknown>(
      EDITOR_KEYS.map(({ accelerator }) => accelerator),
    )
    const items = this.buildMenuTemplate()
      // The keys for text are the same in every app.
      .filter(({ label }) => label !== 'Edit')
      .flatMap(({ submenu }) => (Array.isArray(submenu) ? submenu : []))
      .filter(({ accelerator }) => !known.has(accelerator))
    return [...EDITOR_KEYS, ...own, ...items]
      .filter(({ accelerator }) => Boolean(accelerator))
      .map(
        ({ label, accelerator }) =>
          // A single key such as the right Option key has a name of its own.
          `${formatNativeBindingForDisplay(String(accelerator))
            .split('+')
            .map((key) => KEY_NAMES[key] ?? key)
            .join(' + ')}: ${label}`,
      )
  }

  showKeyboardShortcuts(hostWindow?: BrowserWindow): void {
    const shortcuts = [
      ...this.listShortcuts(),
      '',
      'You can change the keys for LiveEditor in Settings → Shortcuts & sound.',
    ]

    this.showMenuMessageBox(
      {
        type: 'info',
        title: 'Keyboard Shortcuts',
        message: 'Available Keyboard Shortcuts',
        detail: shortcuts.join('\n'),
        buttons: ['OK'],
        defaultId: 0,
      },
      hostWindow,
    )
  }

  destroy(): void {
    this.windowManager = null
    this._configManager = null
  }
}
