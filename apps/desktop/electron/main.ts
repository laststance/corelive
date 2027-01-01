/**
 * @fileoverview Electron Main Process Entry Point
 *
 * This is the main process file for the Electron application. In Electron architecture,
 * the main process is responsible for:
 * - Creating and managing application windows (BrowserWindow instances)
 * - Handling system-level events and native OS integrations
 * - Managing Inter-Process Communication (IPC) between main and renderer processes
 * - Controlling the application lifecycle
 *
 * Why is this separation important?
 * - Security: Main process has full Node.js access, renderers are sandboxed
 * - Performance: Heavy operations run here don't block the UI
 * - Native features: Only main process can access OS-level APIs
 *
 * @module electron/main
 */

import { accessSync, constants } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DOCUMENTATION_URL,
  LIVE_EDITOR_SHORTCUT_IDS,
  type LiveEditorShortcutId,
} from '@corelive/desktop-contract/constants'
import type { AuthUserPayload } from '@corelive/desktop-contract/ipc'
import type { SignOutResult } from '@corelive/desktop-contract/offline-account'
import {
  app,
  BrowserWindow,
  dialog,
  net,
  session,
  powerMonitor,
  protocol,
  shell,
} from 'electron'
import type { WebContents, Event as ElectronEvent } from 'electron'

import { registerAgentHandlers } from './agents/registerAgentHandlers'
import {
  createApplicationsFolder,
  describeThisCopy,
} from './applicationsFolder'
import { applyAndSave } from './applyAndSave'
import type { AutoUpdater as AutoUpdaterType } from './AutoUpdater'
import { createChromeExtension } from './chromeExtension'
import { ConfigManager } from './ConfigManager'
import type { DeepLinkManager as DeepLinkManagerType } from './DeepLinkManager'
import { applyDevUserData } from './devUserData'
import { readHourCycle } from './hourCycle'
import { isRendererReadableConfigPath } from './ipc/ipc-schemas'
import { registerAuthHandlers } from './ipc/registerAuthHandlers'
import { typedHandle } from './ipc/typedHandle'
import { typedSend } from './ipc/typedSend'
import { lazyLoadManager } from './LazyLoadManager'
import { log } from './logger'
import { registerNativeSetting } from './mcp/nativeSettings'
import { MCP_BACKGROUND_SWITCH } from './mcp/protocol'
import { memoryProfiler } from './MemoryProfiler'
import type { MenuManager as MenuManagerType } from './MenuManager'
import type { NotificationManager as NotificationManagerType } from './NotificationManager'
import type { OAuthManager as OAuthManagerType } from './OAuthManager'
import { createOfflineEditor } from './offline/createOfflineEditor'
import {
  isLocalEditorDocument,
  isLocalEditorURL,
  isLocalSettingsDocument,
  LOCAL_EDITOR_SCHEME,
} from './offline/localEditorOrigin'
import {
  LOCAL_EDITOR_CSP,
  serveLocalEditor,
} from './offline/localEditorProtocol'
import { isTrustedAuthSender } from './offline/OfflineEditorIPC'
import type { ShortcutManager as ShortcutManagerType } from './ShortcutManager'
import type { SystemIntegrationErrorHandler as SystemIntegrationErrorHandlerType } from './SystemIntegrationErrorHandler'
import type { SystemTrayManager as SystemTrayManagerType } from './SystemTrayManager'
import { createUiohookShortcutEngine } from './uiohookEngine'
import { applyShortcutRebind } from './utils/applyShortcutRebind'
import { resolveRemoteDebuggingPort } from './utils/debugMode'
import { isSameAccelerator } from './utils/isSameAccelerator'
import {
  isTrustedDashboardNavigation,
  isTrustedClerkHandshake,
} from './utils/isTrustedDashboardNavigation'
import { loadUiohook } from './utils/loadUiohook'
import { openConfigFile } from './utils/openConfigFile'
import { readUpdateHudThemePreference } from './utils/readUpdateHudThemePreference'
import {
  HIDE_APP_ICON_CONFIG_PATH,
  resolveHideAppIcon,
  resolveShowInMenuBar,
  SHOW_IN_MENU_BAR_CONFIG_PATH,
} from './utils/resolveHideAppIcon'
import { WindowManager } from './WindowManager'
import { WindowStateManager } from './WindowStateManager'

// ============================================================================
// Type Definitions
// ============================================================================

// `AuthUserPayload` from `./types/ipc` is the canonical shape — single source of truth.

// ============================================================================
// Remote Debugging (opt-in debug — Issue #61)
// ============================================================================

/**
 * Open a Chrome DevTools Protocol port only when a debug opt-in is set.
 *
 * `CORELIVE_DEBUG=1` opens the default port (9222) unless
 * `CORELIVE_REMOTE_DEBUGGING_PORT` overrides it.
 * A default packaged build sets neither, so no port is opened — the production
 * app exposes no remote-debugging surface unless deliberately launched in debug
 * mode. (DevTools availability is gated separately in WindowManager.)
 */
// Must run at module scope: Chromium reads `remote-debugging-port` during
// browser-process init (before `app.whenReady()` resolves), so appending it
// inside `whenReady` would be a no-op and the CDP port would never open.
// `resolveRemoteDebuggingPort` throws on a bad `CORELIVE_REMOTE_DEBUGGING_PORT`,
// but here — before the `app.whenReady().catch(...)` boot backstop — an
// uncaught throw would crash startup outside the friendly fatal-error path.
// Since this is an opt-in *debug* lever, fail soft: warn loudly (the debug user
// who set the var needs to know it was rejected) and boot without the CDP port.
let remoteDebuggingPort: string | null = null
try {
  remoteDebuggingPort = resolveRemoteDebuggingPort(process.env)
} catch (error) {
  log.warn(
    '⚠️ Ignoring invalid CORELIVE_REMOTE_DEBUGGING_PORT — no CDP port opened.',
    error,
  )
}
if (remoteDebuggingPort) {
  app.commandLine.appendSwitch('remote-debugging-port', remoteDebuggingPort)
}

// EA10: a dev or QA run uses its own userData folder. Must stay before `ready`.
applyDevUserData(app)

// ============================================================================
// Environment Flags
// ============================================================================

/**
 * Environment flags determine behavior differences between development and production.
 * These affect security policies, performance optimizations, and debugging features.
 */
const isDev = process.env.NODE_ENV === 'development'
const mainDirectory = fileURLToPath(new URL('.', import.meta.url))

// Register before app readiness so the bundled renderer has a secure, separate origin.
protocol.registerSchemesAsPrivileged([
  {
    scheme: LOCAL_EDITOR_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

// ============================================================================
// Manager Instances
// ============================================================================

/**
 * Manager instances - organized by initialization strategy
 *
 * Why use global references?
 * - Managers need to be accessible across different app lifecycle events
 * - Proper cleanup requires maintaining references for shutdown sequence
 * - Some managers depend on others, requiring careful initialization order
 */

// Core managers - initialized during app startup
let configManager: ConfigManager
let windowStateManager: WindowStateManager
let windowManager: WindowManager
let offlineEditor: ReturnType<typeof createOfflineEditor> | null = null
/** Set before any window opens; null only while the app starts. */
let applicationsFolder: ReturnType<typeof createApplicationsFolder> | null =
  null
/** The one rule for what needs the Applications folder: settings, agents, and the extension for Chrome. */
const needsMove = (): boolean => applicationsFolder?.place().needsMove === true
/** The running `CoreLive.app`. */
const bundle = join(process.resourcesPath, '../..')
/** Started with its own data folder, as test builds are. */
const hasOwnDataFolder = app.commandLine.hasSwitch('user-data-dir')
let mcpOwner: Promise<(() => void) | undefined> | undefined
let quitAllowed = false
let quitPending = false
let quitPreparation: Promise<boolean> | null = null

/**
 * Guards setupIPCHandlers against a second run. IPC handlers bind the
 * module-level `windowManager`, so they are process-global and only need
 * registering once; `ipcMain.handle` throws on duplicate channels, and the
 * macOS `activate` path can call createWindow (→ setupIPCHandlers) again after
 * every window is closed. The flag turns that re-entry into a no-op.
 */
let ipcHandlersInitialized = false

/**
 * Lazy-loaded managers - initialized only when needed.
 * This improves startup time by deferring non-critical features.
 *
 * Why lazy load?
 * - Auto-updater isn't needed immediately on startup
 * - System tray might not be used by all users
 * - Notifications are event-driven, not needed at launch
 */
let autoUpdater: AutoUpdaterType | null = null
/** The section of Settings that was open last. An opening window starts there. */
let lastSettingsSection: string | null = null
/** Why this CoreLive has no updater, for Settings ▸ Updates. */
let updaterProblem: string | null = null
let finishUpdaterStartup = (): void => {}
const updaterStartup = new Promise<void>((resolve) => {
  finishUpdaterStartup = resolve
})
let systemTrayManager: SystemTrayManagerType | null = null
let finishTrayStartup = (): void => {}
const trayStartup = new Promise<void>((resolve) => {
  finishTrayStartup = resolve
})
let notificationManager: NotificationManagerType | null = null
let shortcutManager: ShortcutManagerType | null = null
/**
 * Guards the one-time attachment of the #125 native key-tap `powerMonitor`
 * listeners (sleep/lock → reset pressed-state, wake/unlock → re-arm). They are
 * app-lifetime, so re-running the deferred ShortcutManager load must not stack
 * duplicate listeners.
 */
let nativeTapPowerListenersAttached = false
let systemIntegrationErrorHandler: SystemIntegrationErrorHandlerType | null =
  null
let menuManager: MenuManagerType | null = null
let deepLinkManager: DeepLinkManagerType | null = null
let oauthManager: OAuthManagerType | null = null

// Current authenticated user information
let activeUser: AuthUserPayload | null = null

/**
 * Queue for deep link URLs received before DeepLinkManager is ready.
 * On macOS, 'open-url' events can fire very early, even before app.whenReady().
 * We queue these URLs and process them once the app is fully initialized.
 */
let pendingDeepLinkUrl: string | null = null

/**
 * Sanitizes a URL for safe logging by removing query parameters.
 * This prevents OAuth tokens, API keys, and other sensitive data from being logged.
 *
 * @param url - The full URL to sanitize
 * @returns A safe representation with only scheme, host, and path (no query string)
 */
function sanitizeUrlForLogging(url: string): string {
  try {
    const parsed = new URL(url)
    // Return only scheme://host/path without query string or hash
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`
  } catch {
    // If URL parsing fails, return a minimal safe representation
    const schemeMatch = url.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/)
    return schemeMatch ? `${schemeMatch[1]}://[invalid-url]` : '[invalid-url]'
  }
}

// ============================================================================
// Early Event Handlers
// ============================================================================

/**
 * Early 'open-url' handler for macOS.
 *
 * CRITICAL: This must be registered BEFORE app.whenReady() to catch
 * deep links that trigger app launch or arrive when app is starting.
 * If registered inside app.whenReady(), URLs are lost!
 */
app.on('open-url', (event, url) => {
  event.preventDefault()
  // Sanitize URL for logging to prevent OAuth tokens from being logged
  log.info('🔗 [Early] Received open-url event:', {
    url: sanitizeUrlForLogging(url),
  })

  if (deepLinkManager && deepLinkManager.isInitialized) {
    // DeepLinkManager ready - handle immediately
    deepLinkManager.handleDeepLink(url)
  } else {
    // Queue for later processing
    log.info('🔗 [Early] Queuing deep link for later processing')
    pendingDeepLinkUrl = url
  }
})

/**
 * Process any queued deep link URLs.
 * Called after DeepLinkManager is fully initialized.
 */
function processPendingDeepLinkUrl(): void {
  if (pendingDeepLinkUrl && deepLinkManager && deepLinkManager.isInitialized) {
    // Sanitize URL for logging to prevent OAuth tokens from being logged
    log.info('🔗 Processing queued deep link URL:', {
      url: sanitizeUrlForLogging(pendingDeepLinkUrl),
    })
    deepLinkManager.handleDeepLink(pendingDeepLinkUrl)
    pendingDeepLinkUrl = null
  }
}

// ============================================================================
// Manager Initialization Helpers
// ============================================================================

/**
 * Ensures the OAuthManager is initialized when needed.
 *
 * OAuth manager handles browser-based OAuth flows required for providers
 * that block WebView authentication (e.g., Google OAuth).
 *
 * @returns The initialized manager or null if dependencies aren't ready
 */
function ensureOAuthManager(): OAuthManagerType | null {
  if (!windowManager) {
    return null
  }

  if (!oauthManager) {
    const { OAuthManager } = require('./OAuthManager.cjs')
    oauthManager = new OAuthManager(windowManager, notificationManager || null)
  }

  return oauthManager
}

/**
 * Ensures the DeepLinkManager is initialized when needed.
 *
 * Deep links allow the app to respond to custom protocol URLs (e.g., corelive://open/task/123).
 * This enables integration with web browsers and other applications.
 *
 * Why lazy load?
 * - Not all app launches are triggered by deep links
 * - Reduces initial memory footprint and startup time
 *
 * @returns The initialized manager or null if dependencies aren't ready
 */
function ensureDeepLinkManager(): DeepLinkManagerType | null {
  // Deep link manager requires window manager to function
  if (!windowManager) {
    return null
  }

  // First-time initialization
  if (!deepLinkManager) {
    const { DeepLinkManager } = require('./DeepLinkManager.cjs')
    deepLinkManager = new DeepLinkManager(
      windowManager,
      notificationManager || null, // Notifications are optional
      app,
    )
  }

  // At this point deepLinkManager is guaranteed to be non-null
  const manager = deepLinkManager!

  // Connect OAuth manager to handle OAuth deep link callbacks
  const oauth = ensureOAuthManager()
  if (oauth && !manager.hasOAuthManager) {
    manager.setOAuthManager(oauth)
  }

  // Initialize if not already done (handles protocol registration)
  if (!manager.isInitialized) {
    manager.initialize()
  }

  return manager
}

/**
 * Sets the currently authenticated user.
 *
 * The editor and Settings are bundled and need no account. Sign-in is handled
 * by the remote login window (Clerk); this function only stores the user info
 * for Electron-side features (e.g., displaying in menu, notifications). The
 * attached account itself is decided by the verified identity, not this payload.
 *
 * @param userPayload - User data from Clerk authentication
 * @returns The active user object
 */
async function setActiveUser(
  userPayload: AuthUserPayload,
): Promise<AuthUserPayload> {
  // Validate payload to prevent security issues
  if (!userPayload || typeof userPayload !== 'object' || !userPayload.clerkId) {
    throw new Error('Invalid user payload: clerkId is required')
  }

  // Store user info (no database sync needed - handled by Dashboard)
  activeUser = {
    clerkId: userPayload.clerkId,
    emailAddresses: userPayload.emailAddresses || [],
    firstName: userPayload.firstName || null,
  }
  // The payload is only a trigger; the controller verifies the account itself (EA2).
  void offlineEditor?.controller.authenticated(activeUser.clerkId)
  return activeUser
}

// ============================================================================
// Content Security Policy
// ============================================================================

/**
 * Content Security Policy (CSP) configuration for enhanced security.
 *
 * CSP is a critical security feature that prevents:
 * - Cross-site scripting (XSS) attacks
 * - Data injection attacks
 * - Unauthorized code execution
 *
 * Why these specific rules?
 * - 'self': Only allow resources from our own origin by default
 * - Clerk domains: Required for authentication UI components
 * - 'unsafe-inline': Unfortunately needed for some React/Next.js inline styles
 * - 'unsafe-eval' (dev only): React 19 / Next.js dev mode reconstructs error
 *   stacks from server components via eval(); never used in production
 * - localhost: Development server connections
 * - data: URIs: For inline images and fonts
 *
 * Note: In production, consider stricter policies and nonces for inline scripts
 */
// React/Next.js dev mode needs eval() for callstack reconstruction (devtools).
// Production builds never call eval(), so we keep the strict policy there.
const scriptSrcDirective = [
  "script-src 'self' 'unsafe-inline'",
  ...(isDev ? ["'unsafe-eval'"] : []),
  'https://clerk.corelive.app',
  'https://*.clerk.accounts.dev',
  'https://*.clerk.dev',
  'https://*.clerk.com',
].join(' ')

const CSP_POLICY = [
  "default-src 'self'",
  // Allow Clerk assets from custom domain (clerk.corelive.app), .dev and .com domains
  scriptSrcDirective,
  "style-src 'self' 'unsafe-inline' https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com",
  "img-src 'self' data: https: https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com",
  "font-src 'self' data: https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com",
  // Include Clerk custom domain, telemetry and .com endpoints in connect-src
  "connect-src 'self' http://localhost:* ws://localhost:* wss://localhost:* https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com https://clerk-telemetry.com",
  "frame-src 'self' https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://clerk.corelive.app https://*.clerk.accounts.dev https://*.clerk.dev https://*.clerk.com",
].join('; ')

/**
 * Configures application-wide security policies.
 *
 * Security is paramount in Electron apps because they combine web content
 * with system-level access. This function implements defense-in-depth:
 *
 * 1. Content Security Policy: Restricts resource loading
 * 2. Permission handling: Controls API access (camera, microphone, etc.)
 * 3. Protocol blocking: Prevents malicious protocol handlers
 *
 * Why is this critical?
 * - Electron apps have Node.js access - one XSS could compromise the system
 * - Users trust desktop apps more than websites
 * - Malicious content could access files, run commands, etc.
 */
function setupSecurity(): void {
  try {
    /**
     * Apply CSP headers to all web requests.
     * This enforces our security policy on every page load.
     */
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            isLocalEditorURL(details.url) ? LOCAL_EDITOR_CSP : CSP_POLICY,
          ],
        },
      })
    })

    /**
     * Permission request handler - controls what APIs web content can access.
     * Default deny approach: explicitly allow only what's needed.
     *
     * Currently allowed:
     * - notifications: For task reminders and updates
     */
    session.defaultSession.setPermissionRequestHandler(
      (
        _webContents: WebContents | null,
        permission: string,
        callback: (permissionGranted: boolean) => void,
      ) => {
        // Deny all permissions by default for security
        const allowedPermissions = ['notifications'] // Only allow notifications
        callback(allowedPermissions.includes(permission))
      },
    )

    /**
     * Permission check handler - additional layer of permission control.
     * This catches any permission checks that bypass the request handler.
     * Deny everything by default for maximum security.
     */
    session.defaultSession.setPermissionCheckHandler(
      (
        _webContents: WebContents | null,
        _permission: string,
        _requestingOrigin: string,
      ): boolean => {
        return false // Deny all permission checks by default
      },
    )
  } catch (error) {
    log.error(
      '❌ Security setup failed:',
      error instanceof Error ? error.message : String(error),
    )
  }
}

// ============================================================================
// Window Creation
// ============================================================================

/** Gives the menu and the agents the updater, also when they ask while CoreLive still starts.
 * @returns Null where CoreLive cannot update itself.
 * @example const updater = await readyUpdater()
 */
async function readyUpdater(): Promise<AutoUpdaterType | null> {
  if (app.isPackaged && !autoUpdater) await updaterStartup
  return autoUpdater
}

/** Tells LiveEditor and the menus what the updater knows now. Settings asks by itself while it is open.
 * {@link AutoUpdaterType} calls it at each step of an update.
 * @example new AutoUpdaterCls(prepareForQuit, foreground, readTheme, showUpdate)
 */
function showUpdate(): void {
  const editor = windowManager?.getLiveEditorWindow()
  if (editor && !editor.isDestroyed())
    typedSend(
      editor.webContents,
      'updater-line-changed',
      autoUpdater?.getLine() ?? null,
    )
  const version = autoUpdater?.getUpdateStatus().update?.version ?? null
  menuManager?.showUpdate(version)
  systemTrayManager?.showUpdate(version, openUpdates)
}

/** Tells whether this account may change the app and its folder. Squirrel, the updater of macOS, has the same rule:
 * otherwise it asks for a password.
 * @example new AutoUpdaterCls(prepareForQuit, foreground, readTheme, showUpdate, mayReplaceApp)
 */
function mayReplaceApp(): boolean {
  try {
    for (const place of [bundle, dirname(bundle)])
      accessSync(place, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/** Opens Settings at Updates, for the menus.
 * @example openUpdates()
 */
function openUpdates(): void {
  // A window that opens now reads it; one that is open gets the event.
  lastSettingsSection = 'Updates'
  windowManager.openSettings()
  const settings = windowManager.getSettingsWindow()
  if (settings)
    typedSend(
      settings.webContents,
      'settings-open-section',
      lastSettingsSection,
    )
}

/**
 * Creates the main application window and initializes all core systems.
 *
 * This is the heart of the Electron app startup sequence. It orchestrates:
 * 1. Performance monitoring setup
 * 2. Core manager initialization (in specific order)
 * 3. Window creation and display
 * 4. Deferred feature loading
 *
 * Why async?
 * - Next.js server startup is asynchronous
 * - Database connections need to be established
 * - Allows proper error handling during initialization
 *
 * The function is split into critical (blocking) and deferred (non-blocking)
 * initialization to optimize perceived startup time.
 *
 * @returns The main application window
 */
/**
 * Load the system-integration manager stack (tray, notifications, shortcuts,
 * and the error handler that orchestrates them).
 * The error handler is constructed here with the managers it orchestrates so
 * system integration initializes as one coherent stack.
 */
async function loadSystemIntegrationStack(): Promise<void> {
  log.info('🔧 [DEFERRED] Loading SystemIntegrationErrorHandler...')
  const SystemIntegrationErrorHandlerCls = await lazyLoadManager.loadComponent(
    'SystemIntegrationErrorHandler',
  )
  systemIntegrationErrorHandler = new SystemIntegrationErrorHandlerCls(
    configManager,
  )
  log.info('✅ [DEFERRED] SystemIntegrationErrorHandler loaded')

  log.info('🔧 [DEFERRED] Loading SystemTrayManager...')
  const SystemTrayManagerCls =
    await lazyLoadManager.loadComponent('SystemTrayManager')
  systemTrayManager = new SystemTrayManagerCls(windowManager)
  windowManager.setTrayBoundsProvider(
    () => systemTrayManager?.getTrayBounds() ?? null,
  )
  log.info('✅ [DEFERRED] SystemTrayManager loaded')

  log.info('🔧 [DEFERRED] Loading NotificationManager...')
  const NotificationManagerCls = await lazyLoadManager.loadComponent(
    'NotificationManager',
  )
  notificationManager = new NotificationManagerCls(
    windowManager,
    systemTrayManager,
    configManager,
  )
  log.info('✅ [DEFERRED] NotificationManager loaded')

  log.info('🔧 [DEFERRED] Loading ShortcutManager...')
  const ShortcutManagerCls =
    await lazyLoadManager.loadComponent('ShortcutManager')
  // Inject the uiohook tap so lone-modifier bindings (e.g. Right ⌥) can register
  // natively; if the native module can't load it degrades to the no-op engine and
  // those binds fall back to chords (existing accelerator behavior is untouched).
  const nativeShortcutEngine = createUiohookShortcutEngine(loadUiohook)
  shortcutManager = new ShortcutManagerCls(
    windowManager,
    notificationManager,
    configManager,
    nativeShortcutEngine,
  )
  log.info('✅ [DEFERRED] ShortcutManager loaded')

  // #125 native key-tap freeze-safety — power-event recovery. A CGEventTap can
  // silently die across display sleep / screen lock; revive it on wake/unlock.
  // And a lone modifier "held across sleep" must not leave a stale pressed-alone
  // key, so drop the pressed-set before sleeping. Attached once (app-lifetime).
  if (!nativeTapPowerListenersAttached) {
    nativeTapPowerListenersAttached = true
    // Sleep / lock: clear in-flight pressed-alone state WITHOUT restarting.
    const dropNativeTapPressedState = () =>
      shortcutManager?.resetNativeTapState()
    powerMonitor.on('suspend', dropNativeTapPressedState)
    powerMonitor.on('lock-screen', dropNativeTapPressedState)
    // Wake / unlock: stop→start the tap so a silently-dead tap revives.
    const reviveNativeTap = () => shortcutManager?.reArmNativeTap()
    powerMonitor.on('resume', reviveNativeTap)
    powerMonitor.on('unlock-screen', reviveNativeTap)
  }

  // Feed the tray the live, display-only hotkey for the LiveEditor toggle item.
  // ShortcutManager is constructed AFTER SystemTrayManager, so this is a setter
  // injection rather than a constructor argument. Only the displayed key is
  // exposed, and only when it holds a real accelerator string.
  systemTrayManager?.setShortcutAcceleratorProvider(() => {
    const current = shortcutManager?.getCurrentShortcuts() ?? {}
    const accelerators: Record<string, string> = {}
    if (typeof current.toggleLiveEditor === 'string') {
      accelerators.toggleLiveEditor = current.toggleLiveEditor
    }
    return accelerators
  })

  log.info('🔧 [DEFERRED] Wiring managers + initializing system integration...')
  systemIntegrationErrorHandler.setManagers(
    systemTrayManager,
    notificationManager,
    shortcutManager,
  )
  await systemIntegrationErrorHandler.initializeSystemIntegration()
  log.info('✅ [DEFERRED] System integration initialized')
  // Boot always builds the tray; a persisted "off" choice hides it right after (#216 D5).
  if (configManager && !resolveShowInMenuBar(configManager))
    await systemTrayManager?.setMenuBarVisible(false)
}

/**
 * Load the deep-link stack: registers `corelive://` protocol handler with
 * the OS and drains any URLs that arrived before the handler was ready.
 */
async function loadDeepLinkStack(): Promise<void> {
  log.info('🔧 [DEFERRED] Initializing DeepLinkManager...')
  const manager = ensureDeepLinkManager()
  if (!manager) {
    return
  }
  log.info('✅ [DEFERRED] DeepLinkManager initialized')
  manager.setNotificationManager(notificationManager)

  // Drain any deep-link URLs received before the manager was ready:
  // 1. URLs from early `open-url` events (before app ready)
  // 2. URLs from command line args (Windows/Linux)
  setTimeout(() => {
    try {
      manager.processPendingUrl()
      processPendingDeepLinkUrl()
    } catch (error) {
      log.warn('⚠️ Failed to process pending deep link URL', error)
    }
  }, 1000)
}

/** Starts the verified local listener against the ordinary Electron workspace owner.
 * @example await openMcpOwner(runtime,windows,config)
 */
async function openMcpOwner(
  runtime: ReturnType<typeof createOfflineEditor>,
  windows: WindowManager,
  config: ConfigManager,
) {
  const [{ startMcpOwner }, { createAppActions }, { runNativeAction }] =
    await Promise.all([
      import('./mcp/bridgeOwner'),
      import('./mcp/appActions'),
      import('./mcp/nativeActions'),
    ])
  const profileDirectory = app.getPath('userData')
  const native = {
    windows,
    config,
    menu: () => menuManager,
    updater: readyUpdater,
    prepareQuit: prepareForQuit,
    needsMove,
  }
  return startMcpOwner(
    profileDirectory,
    createAppActions({
      profileDirectory,
      runtime,
      native: async (call) => runNativeAction(native, runtime, call),
      signOutDevice,
    }),
  )
}

/**
 * The one sign-out implementation (C23): `auth-logout` (login window) and the Settings
 * `account.signOut` / `account.notNow` capabilities all run D3 steps 1-4 through here.
 * A failed disk flush cancels the sign-out and keeps the editor up for Retry/Copy (step 1).
 * @param run - The controller operation to run (`signOut` or `notNow`).
 * @returns The controller's result; `flush-failed` leaves the active user untouched.
 * @example const result = await signOutDevice(() => controller.signOut())
 */
async function signOutDevice(
  run: () => Promise<SignOutResult>,
): Promise<SignOutResult> {
  const result = await run()
  if (result.status === 'flush-failed') {
    windowManager.showLiveEditor()
    return result
  }
  activeUser = null
  return result
}

async function createWindow(background = false): Promise<void> {
  // A real window focus ends the quiet startup, including a tray or shortcut open.
  let foreground = !background
  if (background && app.isPackaged) {
    app.once('browser-window-focus', () => {
      foreground = true
      autoUpdater?.enableAutomaticChecks()
    })
  }

  // Monitor memory in both development and packaged runs.
  memoryProfiler.startMonitoring()

  /**
   * Critical initialization phase - these must complete before showing window.
   * Order matters here due to dependencies between managers.
   */
  const criticalInit = async (): Promise<{
    dashboardUrl: string
  }> => {
    // Initialize configuration manager
    configManager = new ConfigManager()

    // Apply the persisted dock-icon policy BEFORE any window shows (the first one
    // is openStartupPanel below), so a hidden icon stays hidden across a cold
    // Start-at-Login restart without waiting on the renderer's ElectronStartupSync
    // round-trip — a REMOTE load that can be slow or never complete at login,
    // leaving the icon visible. Setting 'accessory' before the app activates a
    // window also avoids the stale Cmd+Tab entry a later regular→accessory flip
    // leaves. macOS-only; the default 'regular' needs no action when false. (#112)
    if (process.platform === 'darwin' && resolveHideAppIcon(configManager)) {
      app.setActivationPolicy('accessory')
    }

    // Initialize window state manager
    windowStateManager = new WindowStateManager(configManager)

    // Development uses the local Next.js server; packaged builds use the Dashboard.
    const dashboardUrl = isDev
      ? 'http://localhost:4991'
      : 'https://corelive.app'

    // Initialize window manager with server URL and managers
    windowManager = new WindowManager(
      dashboardUrl,
      configManager,
      windowStateManager,
    )
    windowManager.hourCycle = readHourCycle()
    windowManager.followAppSwitches(app)

    offlineEditor = createOfflineEditor(
      windowManager,
      configManager,
      mainDirectory,
      { signOutDevice, isOnline: () => net.isOnline() },
    )
    const { controller, ipc } = offlineEditor
    applicationsFolder = createApplicationsFolder({
      bundle,
      hasOwnDataFolder,
      config: configManager,
      windows: windowManager,
      saveWriting: async () =>
        ipc.flushForFile(controller.getSnapshot().generation),
      prepareQuit: prepareForQuit,
    })
    setupIPCHandlers()
    // Local readiness is read from disk; optional authentication/sync never blocks startup.
    await offlineEditor.controller.initialize()
    if (process.platform === 'darwin') {
      // Startup and activation can overlap. Both callers share a single socket listener.
      mcpOwner ??= openMcpOwner(
        offlineEditor,
        windowManager,
        configManager,
      ).catch(() => {
        log.warn('CoreLive MCP could not open its local connection')
        return undefined
      })
      await mcpOwner
    }
    if (!background) windowManager.openStartupPanel()

    return { dashboardUrl }
  }

  // Deferred initialization - happens after the startup panel is opened
  const deferredInit = async (): Promise<void> => {
    try {
      // MenuManager always loads (works under xvfb)
      log.info('🔧 [DEFERRED] Loading MenuManager...')
      const MenuManagerCls = await lazyLoadManager.loadComponent('MenuManager')
      menuManager = new MenuManagerCls(
        readyUpdater,
        () => offlineEditor?.noteFiles ?? null,
        () => offlineEditor?.ipc.openYear(),
        () => applicationsFolder?.offerMove() ?? false,
        () => offlineEditor?.ipc.openDetails(),
        openUpdates,
      )

      // The menu bar is companion chrome after main-window retirement (T18):
      // View/Window roles target whatever window is focused; New Task opens
      // the browser. MenuManager.initialize takes no main-window reference —
      // there has been none to pass since T18.
      if (menuManager) {
        menuManager.initialize(windowManager, configManager)
      }
      log.info('✅ [DEFERRED] MenuManager loaded')

      await loadSystemIntegrationStack()
      // The startup preference has been applied. Menu bar changes can now run.
      finishTrayStartup()

      // Only an app in the Applications folder can replace itself; from the DMG it would find an update for nothing.
      if (app.isPackaged && app.isInApplicationsFolder()) {
        // Keep updater startup isolated so a failure cannot block the app.
        try {
          const AutoUpdaterCls =
            await lazyLoadManager.loadComponent('AutoUpdater')
          // The download window paints the workspace's theme (#214), read when the window opens.
          autoUpdater = new AutoUpdaterCls(
            prepareForQuit,
            foreground,
            () =>
              readUpdateHudThemePreference(
                offlineEditor?.controller.getSnapshot(),
              ),
            showUpdate,
            mayReplaceApp,
          )
        } catch (autoUpdaterError) {
          log.error('❌ Failed to initialize AutoUpdater:', autoUpdaterError)
          updaterProblem = 'Error in auto-updater'
        }
      } else {
        log.info('AutoUpdater skipped outside the Applications folder')
        updaterProblem = 'Update checks are available in the installed app.'
      }
      finishUpdaterStartup()

      await loadDeepLinkStack()

      // No main-window close-to-tray wiring after T18 — the surviving panels own
      // their own close behavior (LiveEditor via live-editor-window-* IPC).
    } catch (error) {
      // A failed tray startup must let waiting requests report the refusal.
      finishTrayStartup()
      if (!autoUpdater) updaterProblem ??= 'Error in auto-updater'
      finishUpdaterStartup()
      log.error('❌ Deferred initialization failed:', error)
      // Continue without non-critical components
    }
  }

  // Run critical initialization directly. Its return value (dashboardUrl) is no
  // longer consumed here now that the Electron main window is retired (T18);
  // criticalInit still wires up the renderer origin internally.
  await criticalInit()

  // Run deferred initialization
  setImmediate(async () => {
    try {
      log.info('🔄 Starting deferred initialization...')
      await deferredInit()
      log.info('✅ Deferred initialization completed successfully')
    } catch (error) {
      console.error('❌ Main: Deferred initialization failed:', error)
      log.error('❌ Main: Deferred initialization failed:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
      })
    }
  })

  // Set up IPC handlers immediately (they handle lazy loading internally)
  setupIPCHandlers()
}

// ============================================================================
// IPC Handlers
// ============================================================================

/**
 * Sets up all IPC (Inter-Process Communication) handlers.
 *
 * IPC is the bridge between the main process (this file) and renderer processes
 * (web pages). Electron uses IPC because:
 * - Renderer processes are sandboxed for security
 * - Main process has full system access
 * - This separation prevents web content from accessing sensitive APIs
 *
 * Handler types:
 * - handle(): For async request-response (like API calls)
 * - on(): For one-way messages or events
 *
 * All handlers follow these patterns:
 * 1. Input validation (never trust renderer input)
 * 2. Error handling (graceful degradation)
 * 3. Proper cleanup (prevent memory leaks)
 */

/**
 * Strip user-authored LiveEditor note text from a config snapshot before
 * exposing it via generic config snapshot channels. The note map is personal
 * scratch content that no IPC channel surfaces any more (legacy notes are kept
 * only as migration evidence). Any window sees only LiveEditor metadata.
 *
 * @param snapshot - The full config object as returned by `ConfigManager.getAll()`.
 * @returns A shallow clone with `liveEditor.notes` removed.
 */
function redactLiveEditorNotes(
  snapshot: Record<string, unknown>,
): Record<string, unknown> {
  const liveEditor = snapshot.liveEditor
  if (!liveEditor || typeof liveEditor !== 'object') return snapshot
  const { notes: _notes, ...rest } = liveEditor as Record<string, unknown>
  return { ...snapshot, liveEditor: rest }
}

function setupIPCHandlers(): void {
  // Register IPC channels exactly once per process. A macOS re-launch via the
  // `activate` handler can call createWindow again, which would re-enter here
  // and make `ipcMain.handle` throw on the already-registered channels.
  if (ipcHandlersInitialized) {
    return
  }
  ipcHandlersInitialized = true

  /**
   * Basic app control handlers.
   * These provide controlled access to app-level functions.
   */

  // Returns current app version for display in UI
  typedHandle('app-version', () => {
    return app.getVersion()
  })

  // Allows renderer to trigger app shutdown
  typedHandle('app-quit', () => {
    app.quit()
  })

  // Panel settings (Zod-validated). Setters persist config and apply to the
  // live window inside WindowManager, so these handlers only delegate.
  typedHandle('live-editor-get-visible-on-all-workspaces', () => {
    if (!windowManager) return false
    return windowManager.getLiveEditorVisibleOnAllWorkspaces()
  })

  typedHandle(
    'live-editor-set-visible-on-all-workspaces',
    (_event, enabled) => {
      if (!windowManager) return false
      return windowManager.saveLiveEditorVisibleOnAllWorkspaces(enabled)
    },
  )

  typedHandle('live-editor-window-get-always-on-top', () => {
    if (!windowManager) return false
    return windowManager.getLiveEditorAlwaysOnTop()
  })

  typedHandle('live-editor-window-set-always-on-top', (_event, enabled) => {
    if (!windowManager) return false
    return windowManager.saveLiveEditorAlwaysOnTop(enabled)
  })

  typedHandle('live-editor-window-get-hide-on-app-switch', () => {
    if (!windowManager) return false
    return windowManager.getLiveEditorHideOnAppSwitch()
  })

  typedHandle(
    'live-editor-window-set-hide-on-app-switch',
    (_event, enabled) => {
      if (!windowManager) return false
      return windowManager.saveLiveEditorHideOnAppSwitch(enabled)
    },
  )

  // ────────────────────────────────────────────────────────────────────────
  // LiveEditor Window IPC handlers
  //
  // Why a separate block: LiveEditor is a frameless transparent panel with
  // its own preload; window channels live together so the contract
  // between preload-offline-editor.ts and main.ts is easy to audit.
  // ────────────────────────────────────────────────────────────────────────
  typedHandle('live-editor-window-show', () => {
    if (!windowManager) return
    windowManager.showLiveEditor()
  })

  typedHandle('live-editor-window-hide', async () => {
    if (!windowManager) return
    await windowManager.hideLiveEditor()
  })

  typedHandle('live-editor-window-set-opacity', (_event, value) => {
    if (!windowManager) return 1
    return windowManager.setLiveEditorOpacity(value).opacity
  })

  typedHandle('live-editor-window-get-opacity', () => {
    if (!windowManager) return 1
    return windowManager.getLiveEditorOpacity()
  })

  typedHandle('live-editor-window-get-bounds', () => {
    try {
      if (windowManager?.hasLiveEditorWindow()) {
        const win = windowManager.getLiveEditorWindow()
        if (win && !win.isDestroyed()) {
          return win.getBounds()
        }
      }
      return null
    } catch (error) {
      log.error('Failed to get LiveEditor window bounds:', error)
      return null
    }
  })

  typedHandle('live-editor-window-set-bounds', (_event, bounds) => {
    try {
      if (windowManager?.hasLiveEditorWindow()) {
        const win = windowManager.getLiveEditorWindow()
        if (win && !win.isDestroyed()) {
          win.setBounds(bounds)
        }
      }
      return true
    } catch (error) {
      log.error('Failed to set LiveEditor window bounds:', error)
      return false
    }
  })

  /**
   * Rebind ONE of the two LiveEditor toggle slots — the shared body behind both
   * set-shortcut handlers, so the cross-slot duplicate guard can't be
   * implemented on one slot and forgotten on the other.
   * @param slotId - Which slot to write: `'toggleLiveEditor'` or `'toggleLiveEditorSecondary'`.
   * @param accelerator - The requested accelerator, or `''` to disable that slot.
   * @returns
   * - `true` when the accelerator bound exactly as requested (or was an intentional `''` disable)
   * - `false` on a conflict, a silent fallback substitution, or a duplicate of the other slot
   * @example
   * setLiveEditorShortcutSlot('toggleLiveEditorSecondary', 'lone-modifier:rightOption') // => true
   */
  const setLiveEditorShortcutSlot = (
    slotId: LiveEditorShortcutId,
    accelerator: string,
  ): boolean => {
    if (!configManager) return false

    // Reject a key already held by the OTHER slot. Two slots on one accelerator
    // is never what the user meant, and both registrars mishandle it: a chord
    // trips handleShortcutConflict (firing a misleading "Shortcut Changed" toast
    // before the rollback), and the native tap keys bindings by keycode — the
    // second bind would orphan the first, then unbinding either would kill both.
    const otherSlotId = LIVE_EDITOR_SHORTCUT_IDS.find((id) => id !== slotId)
    const otherAccelerator =
      configManager.get<string>(`shortcuts.${otherSlotId}`, '') ?? ''
    if (isSameAccelerator(accelerator, otherAccelerator)) return false

    // Try to register first; only persist on success so the renderer's
    // returned boolean accurately reflects whether the new accelerator is
    // live. `shortcuts.*` is the single store both slots read and write —
    // ShortcutManager registers from it, so a rollback here restores the
    // genuinely live binding even when the generic keybind UI did the rebind.
    const previous = configManager.get<string>(`shortcuts.${slotId}`, '') ?? ''
    if (shortcutManager) {
      try {
        // Reject a hard failure OR a silently-substituted fallback as a
        // conflict, so the renderer's boolean reflects the real binding
        // (§6e Design B; handleShortcutConflict itself is left untouched).
        if (
          !applyShortcutRebind(shortcutManager, slotId, accelerator, previous)
        ) {
          return false
        }
      } catch (error) {
        log.error('Failed to update LiveEditor shortcut:', error)
        return false
      }
    } else {
      // No live registrar (system integration disabled, or the deferred stack
      // hasn't loaded yet): `updateShortcuts` — which normally does this write —
      // never ran, so persist the choice here or it would vanish on read-back
      // and never reach the next registration pass.
      if (!configManager.set(`shortcuts.${slotId}`, accelerator)) return false
    }
    // Keep the tray's displayed LiveEditor hotkey in sync with the rebind.
    systemTrayManager?.refreshTrayMenu()
    return true
  }

  typedHandle('live-editor-config-get-shortcut', () => {
    if (!configManager) return ''
    // Read the CANONICAL store ShortcutManager registers from, like the
    // secondary-slot getter does. This used to read the legacy
    // `liveEditor.shortcut` mirror, which only this UI ever wrote — so it stayed
    // empty on every profile that never touched it and the box showed "unbound"
    // while Alt+Space was live. That empty box beside the second slot would read
    // as "slot 1 is free" right before the duplicate guard rejected it.
    const chosen =
      configManager.get<string>('shortcuts.toggleLiveEditor', '') ?? ''
    // When another app has the chosen keys, the ones that work now are what every window has to name.
    return chosen === ''
      ? ''
      : (shortcutManager?.getRegisteredShortcuts().toggleLiveEditor ?? chosen)
  })

  registerNativeSetting('live-editor-config-set-shortcut', (accelerator) =>
    setLiveEditorShortcutSlot('toggleLiveEditor', accelerator),
  )

  typedHandle('live-editor-config-get-shortcut-secondary', () => {
    if (!configManager) return ''
    return (
      configManager.get<string>('shortcuts.toggleLiveEditorSecondary', '') ?? ''
    )
  })

  registerNativeSetting(
    'live-editor-config-set-shortcut-secondary',
    (accelerator) =>
      setLiveEditorShortcutSlot('toggleLiveEditorSecondary', accelerator),
  )

  // Configuration management IPC handlers (Zod-validated)
  typedHandle('config-get', (_event, path, defaultValue) => {
    if (!configManager) {
      throw new Error('Configuration manager not initialized')
    }
    // Defense in depth: typedHandle validates this first, but the handler also
    // refuses unknown LiveEditor subpaths before ConfigManager can read notes.
    if (!isRendererReadableConfigPath(path)) {
      throw new Error('LiveEditor note content requires its dedicated channel')
    }
    const value = configManager.get(path, defaultValue)
    if (path === 'liveEditor') {
      return redactLiveEditorNotes({ liveEditor: value }).liveEditor
    }
    return value
  })

  typedHandle('config-set', (_event, path, value) => {
    if (!configManager) {
      throw new Error('Configuration manager not initialized')
    }
    return configManager.set(path, value)
  })

  typedHandle('config-get-all', () => {
    if (!configManager) {
      return {}
    }
    return redactLiveEditorNotes(configManager.getAll())
  })

  typedHandle('config-get-section', (_event, section) => {
    if (!configManager) {
      return null
    }
    const result = configManager.getSection(section)
    if (section === 'liveEditor' && result && typeof result === 'object') {
      // Strip free-text legacy notes from the generic getter; anyone asking
      // for the LiveEditor section gets only metadata.
      const { notes: _notes, ...rest } = result as Record<string, unknown>
      return rest
    }
    return result as Record<string, unknown> | null
  })

  typedHandle('config-update', (_event, updates) => {
    if (!configManager) {
      return false
    }
    return configManager.update(updates)
  })

  typedHandle('config-reset', () => {
    if (!configManager) {
      return false
    }
    return configManager.reset()
  })

  typedHandle('config-reset-section', (_event, section) => {
    if (!configManager) {
      return false
    }
    return configManager.resetSection(section)
  })

  typedHandle('config-validate', () => {
    if (!configManager) {
      return {
        isValid: false,
        errors: ['Configuration manager not initialized'],
      }
    }
    return configManager.validate()
  })

  // Security: filesystem paths are chosen by main-process dialogs, never
  // accepted from renderer input. A compromised renderer can trigger the
  // dialog but cannot write/read arbitrary paths.
  typedHandle('config-export', async () => {
    if (!configManager) {
      return false
    }
    // No main window to parent the dialog to after T18; an unparented save
    // dialog is the behavior the previous `?? undefined` fallback already took.
    const result = await dialog.showSaveDialog({
      title: 'Export configuration',
      defaultPath: 'corelive-config.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePath) {
      return false
    }
    return configManager.exportConfig(result.filePath)
  })

  typedHandle('config-import', async () => {
    if (!configManager) {
      return false
    }
    // Unparented open dialog after T18 (see config-export above).
    const result = await dialog.showOpenDialog({
      title: 'Import configuration',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    })
    const filePath = result.filePaths[0]
    if (result.canceled || !filePath) {
      return false
    }
    return configManager.importConfig(filePath)
  })

  typedHandle('config-backup', () => {
    if (!configManager) {
      return null
    }
    return configManager.backup()
  })

  typedHandle('config-get-paths', () => {
    if (!configManager) {
      return { config: '', windowState: '', directory: '' }
    }
    return configManager.getConfigPaths()
  })

  // Security: path is resolved from ConfigManager only — renderer cannot supply
  // an arbitrary filesystem target (same rule as config-export/import).
  registerNativeSetting('config-open', async () => {
    if (!configManager) {
      return false
    }
    const { config: configPath } = configManager.getConfigPaths()
    return openConfigFile(configPath)
  })

  // Authentication IPC handlers; `auth-set-user` from the login window also
  // triggers the native login → LiveEditor handoff.
  registerAuthHandlers({
    getActiveUser: () => activeUser,
    setActiveUser,
    clearActiveUser: async () => {
      const result = await signOutDevice(async () =>
        offlineEditor!.controller.signOut(),
      )
      return result.status !== 'flush-failed'
    },
    authorize: (event) =>
      Boolean(offlineEditor && isTrustedAuthSender(event, windowManager)),
    sessionUnavailable: () => offlineEditor?.controller.sessionUnavailable(),
    getWindowManager: () => windowManager ?? null,
  })

  // Hide App Icon (Dock visibility) IPC handler - macOS only
  registerNativeSetting('settings:setHideAppIcon', async (hide) => {
    try {
      // This API is macOS-only - check platform first
      if (process.platform !== 'darwin') {
        log.info('settings:setHideAppIcon - Not supported on this platform')
        return true // Return true to indicate success (no-op on non-macOS)
      }

      // Persist so the main process re-applies this at the NEXT boot, before any
      // window shows — the renderer round-trip (ElectronStartupSync) that pushes
      // this can be slow or never run on a cold Start-at-Login restart (#112).
      // This write is also what SEEDS config for an existing user whose
      // hideAppIcon only ever lived in renderer localStorage.
      //
      // If the write fails (unwritable userData / full disk), the next cold restart
      // would read the OLD value and reintroduce #112, so the icon goes back too and
      // the switch says that nothing changed.
      const persisted = await applyAndSave({
        before:
          configManager?.get<boolean>(HIDE_APP_ICON_CONFIG_PATH, false) ??
          false,
        next: hide,
        apply: (isHidden) => {
          // accessory = no Dock icon / no Cmd+Tab entry; regular = normal app.
          app.setActivationPolicy(isHidden ? 'accessory' : 'regular')
          return true
        },
        save: (isHidden) =>
          configManager?.set(HIDE_APP_ICON_CONFIG_PATH, isHidden) ?? false,
      })

      log.info(
        `Dock icon visibility changed: ${hide ? 'hidden' : 'visible'} (persisted: ${persisted})`,
      )
      return persisted
    } catch (error) {
      log.error(
        'settings:setHideAppIcon - Failed to change dock icon visibility:',
        error,
      )
      return false
    }
  })

  // Show in Menu Bar IPC handler — shows/hides the tray (menu-bar) icon and persists the
  // choice in `behavior.showInMenuBar`; boot hides the freshly created tray again when the
  // stored value is false (resolveShowInMenuBar). See SystemTrayManager.setMenuBarVisible.
  registerNativeSetting(
    'settings:setShowInMenuBar',
    async (show) => {
      try {
        if (!systemTrayManager) {
          log.warn(
            'settings:setShowInMenuBar - systemTrayManager not available',
          )
          return false
        }
        const tray = systemTrayManager
        // Persist only a choice that actually applied, so the toggle stays truthful after a restart.
        const didSave = await applyAndSave({
          before:
            configManager?.get<boolean>(SHOW_IN_MENU_BAR_CONFIG_PATH, true) ??
            true,
          next: show,
          apply: async (isShown) => tray.setMenuBarVisible(isShown),
          save: (isShown) =>
            configManager?.set(SHOW_IN_MENU_BAR_CONFIG_PATH, isShown) === true,
        })
        log.info(
          `settings:setShowInMenuBar - Menu bar ${show ? 'shown' : 'hidden'}: ${didSave}`,
        )
        return didSave
      } catch (error) {
        log.error(
          'settings:setShowInMenuBar - Failed to change menu bar visibility:',
          error,
        )
        return false
      }
    },
    trayStartup,
  )

  // Start at Login IPC handler
  registerNativeSetting('settings:setStartAtLogin', (startAtLogin) => {
    // macOS would keep a path that goes away with the DMG. Turning it off always works.
    if (startAtLogin && needsMove()) return false
    try {
      app.setLoginItemSettings({
        openAtLogin: startAtLogin,
      })
      // macOS can refuse without an error, for example until the person approves it.
      const isRegistered = app.getLoginItemSettings().openAtLogin
      log.info(`Start at login setting changed: ${isRegistered}`)
      return isRegistered === startAtLogin
    } catch (error) {
      log.error(
        'settings:setStartAtLogin - Failed to change start at login setting:',
        error,
      )
      return false
    }
  })

  // Get current login item settings
  typedHandle('settings:getLoginItemSettings', () => {
    try {
      return app.getLoginItemSettings()
    } catch (error) {
      log.error(
        'settings:getLoginItemSettings - Failed to get login item settings:',
        error,
      )
      return { openAtLogin: false }
    }
  })

  // Reset the Settings popover to default size and re-anchor to the tray.
  typedHandle('settings:resetPopoverSize', () => {
    try {
      if (windowManager) {
        return windowManager.resetSettingsPopoverSize().persisted
      }
      log.warn('settings:resetPopoverSize - windowManager not available')
      return false
    } catch (error) {
      log.error(
        'settings:resetPopoverSize - Failed to reset popover size:',
        error,
      )
      return false
    }
  })

  // The CoreLive extension for Chrome
  const chromeExtension = createChromeExtension({
    resources: process.resourcesPath,
    home: app.getPath('home'),
    isPackaged: app.isPackaged,
    isInApplications: !needsMove(),
    hasOwnDataFolder,
    reveal: (folder) => shell.showItemInFolder(folder),
  })
  void chromeExtension.repair()
  typedHandle('settings:getChromeExtension', chromeExtension.isOn)
  typedHandle('settings:setChromeExtension', async (_event, enabled) =>
    chromeExtension.set(enabled),
  )
  typedHandle('settings:lastSection', (_event, section) => {
    lastSettingsSection = section ?? lastSettingsSection
    return lastSettingsSection
  })
  typedHandle('settings:openDocumentation', async () =>
    shell.openExternal(DOCUMENTATION_URL),
  )
  typedHandle('settings:close', () => windowManager?.hideSettings())
  typedHandle('settings:showChromeExtensionFolder', () => {
    const isShown = chromeExtension.showFolder()
    // The next steps are in Chrome, and Settings has the words for them.
    if (isShown) windowManager?.keepSettingsOpen()
    return isShown
  })

  registerAgentHandlers(
    () => windowManager?.getSettingsWindow() ?? null,
    () => !needsMove(),
  )

  // OAuth IPC handlers for browser-based OAuth flows
  // OAuth IPC handlers (Zod-validated)
  // Used when WebView OAuth is blocked (e.g., Google OAuth)
  typedHandle('oauth-start', async (event, provider) => {
    try {
      const oauth = ensureOAuthManager()
      if (!oauth) {
        throw new Error('OAuth manager not initialized')
      }
      if (!oauth.isProviderSupported(provider)) {
        throw new Error(`Unsupported OAuth provider: ${provider}`)
      }
      // Pass the initiating renderer so the resulting one-time sign-in ticket is
      // pushed back to THIS window only (single recipient → no double-consume).
      return await oauth.startOAuthFlow(provider, event.sender)
    } catch (error) {
      log.error('Failed to start OAuth flow:', error)
      return {
        state: null,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  })

  typedHandle('oauth-get-supported-providers', () => {
    const oauth = ensureOAuthManager()
    return oauth ? oauth.getSupportedProviders() : []
  })

  typedHandle('oauth-cancel', (_event, state) => {
    const oauth = ensureOAuthManager()
    if (oauth) {
      oauth.cancelPendingFlow(state ?? null)
    }
    return true
  })

  typedHandle('oauth-get-pending-token', (event) => {
    const oauth = ensureOAuthManager()
    // Pass the requesting window so the PULL releases the one-time ticket only
    // to the window that STARTED the flow (scoped in getPendingSignInToken).
    return oauth ? oauth.getPendingSignInToken(event.sender) : null
  })

  typedHandle('oauth-clear-pending-token', () => {
    const oauth = ensureOAuthManager()
    if (oauth) {
      oauth.clearPendingSignInToken()
    }
    return true
  })

  // Auto-updater IPC handlers (Zod-validated)
  typedHandle('updater-check-for-updates', async () => {
    if (applicationsFolder?.offerMove()) return true
    if (autoUpdater) {
      await autoUpdater.manualCheckForUpdates()
      return true
    }
    return false
  })

  typedHandle(
    'updater-download',
    (_event, version) => autoUpdater?.startAvailableDownload(version) ?? false,
  )

  typedHandle('updater-quit-and-install', async () => {
    if (autoUpdater) {
      return autoUpdater.quitAndInstall()
    }
    return false
  })

  typedHandle('updater-line', () => autoUpdater?.getLine() ?? null)
  typedHandle('updater-dismiss-line', (_event, message) =>
    autoUpdater?.dismissLine(message),
  )

  typedHandle('updater-get-status', () => {
    if (autoUpdater) {
      return autoUpdater.getUpdateStatus()
    }
    return {
      updateAvailable: false,
      updateDownloaded: false,
      downloadProgress: null,
      isChecking: false,
      // "Check for Updates..." in the menu needs an answer also where there is no updater.
      message: updaterProblem,
      update: null,
    }
  })
}

// ============================================================================
// Application Lifecycle
// ============================================================================

/**
 * Application Entry Point and Lifecycle Management
 *
 * Electron apps follow a specific lifecycle:
 * 1. App starts → 'will-finish-launching' event
 * 2. App ready → 'ready' event (can create windows)
 * 3. Windows open → user interaction
 * 4. Windows close → 'window-all-closed' event
 * 5. App quits → 'before-quit' event
 */

/**
 * Single Instance Lock
 *
 * Ensures only one instance of the app runs at a time.
 * This prevents:
 * - Multiple database connections
 * - Port conflicts (Next.js server)
 * - Confusing UX with duplicate windows
 * - Resource waste
 */
const gotTheLock = app.requestSingleInstanceLock(describeThisCopy(bundle))

if (!gotTheLock) {
  // Another instance is running, quit this one
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine, _directory, data) => {
    void applicationsFolder?.opened(commandLine, data)
  })
  /**
   * App ready event - fired when Electron has finished initialization.
   * This is where we:
   * 1. Set up security policies
   * 2. Open the startup panel (LiveEditor, hidden until it resolves)
   * 3. Initialize all systems
   */
  app
    .whenReady()
    .then(async () => {
      // Setup security policies before any window creation
      setupSecurity()
      protocol.handle(LOCAL_EDITOR_SCHEME, async (request) =>
        serveLocalEditor(request, join(mainDirectory, '..', 'renderer')),
      )

      // Boot the Electron companion (auxiliary panels only; main is retired).
      await createWindow(process.argv.includes(MCP_BACKGROUND_SWITCH))

      /**
       * macOS-specific: 'activate' event.
       * Fired when user clicks dock icon. By convention, macOS apps
       * recreate windows instead of quitting when all windows are closed.
       */
      app.on('activate', () => {
        const allWindows = BrowserWindow.getAllWindows()
        // No windows exist at all (every panel was closed; the app stayed
        // tray-resident per window-all-closed).
        if (allWindows.length === 0) {
          // If the app already booted once, the manager stack is live. Re-running
          // the full createWindow() here would build a SECOND ConfigManager /
          // WindowManager / tray / shortcut stack on top of it with no teardown —
          // leaking a duplicate tray icon and clashing global-shortcut
          // registrations. Just surface LiveEditor (or the login window when
          // signed out) through the existing WindowManager.
          if (windowManager) {
            windowManager.restoreFromTray()
            return
          }
          // Genuinely uninitialized (boot never completed): recreate from scratch.
          // createWindow is async; leaving the promise unhandled would swallow
          // a boot failure here silently, so log any rejection instead.
          void createWindow().catch((error: unknown) => {
            log.error('Failed to recreate window on activate:', error)
          })
          return
        }
        // Windows exist but no *real* one is visible — e.g. a panel-only startup
        // whose panel was later closed, or every panel hidden to the tray. A dock
        // click must always surface something, so surface LiveEditor (or the
        // login window when signed out) via restoreFromTray. The startup pill is
        // retired with the main window (T18), so any visible window counts as real.
        // The window with the progress of an update cannot be used, so it does not count either.
        const isAnyRealWindowVisible = allWindows.some(
          (window) => window.isVisible() && window.isFocusable(),
        )
        if (!isAnyRealWindowVisible) {
          windowManager?.restoreFromTray()
        }
      })
    })
    .catch((bootError: unknown) => {
      // Last-resort backstop: a throw anywhere in the boot chain (corrupt config
      // read, window creation, security setup) would otherwise be an unhandled
      // rejection that leaves the user staring at nothing. Fail loud — log,
      // surface a dialog, and quit rather than leaving a silent blank boot.
      log.error('Fatal error during app startup:', bootError)
      dialog.showErrorBox(
        'CoreLive failed to start',
        `An unexpected error occurred during startup:\n\n${String(bootError)}`,
      )
      app.quit()
    })
}

/**
 * Window close behavior for macOS.
 *
 * macOS convention: closing all windows keeps the app alive. With the main
 * window retired, CoreLive is a tray-resident companion (LiveEditor / login /
 * Settings) — closing every panel leaves it running in the menu bar; the user
 * quits explicitly via Cmd+Q, the app menu, or the tray's Quit. (T10 / design
 * Open Question #6: stay tray-resident, never quit on the last panel close.)
 *
 * This handler is intentionally empty to follow that guideline.
 *
 * Summon-surface note (why staying alive at zero windows is not a soft-lock):
 * in the default config at least one route back to a window always remains —
 * the Dock icon re-opens via the `activate` handler above, the always-registered
 * global shortcut Alt+Space (`toggleLiveEditor`) creates + shows LiveEditor from
 * anywhere, and the tray's menu offers a restore item. Becoming truly headless
 * needs the exotic combination of Hide-App-Icon (accessory Dock) AND
 * Show-in-Menu-Bar=false (tray destroyed) AND rebinding Alt+Space to an empty /
 * unregistrable accelerator — narrow enough to accept here; revisit (e.g. force
 * the tray to stay while the Dock is hidden) if it is ever reported.
 */
app.on('window-all-closed', () => {
  // Stay tray-resident: no app.quit() here. Quitting is always explicit
  // (Cmd+Q / app menu / tray Quit), never an implicit last-panel-close side effect.
})

/**
 * Application cleanup handler.
 *
 * Ensures graceful shutdown by:
 * 1. Saving user state (window positions, settings)
 * 2. Closing database connections properly
 * 3. Removing system integrations (shortcuts, tray icons)
 * 4. Stopping background processes
 *
 * Why cleanup order matters:
 * - Reverse order of initialization prevents dependency issues
 * - User-facing features cleaned up first (can fail gracefully)
 * - Core services cleaned up last (must succeed)
 *
 * This prevents:
 * - Data corruption from abrupt shutdown
 * - Memory leaks from orphaned processes
 * - System resource leaks (tray icons persisting)
 */
/** Drains acknowledged writing, and a file that is being saved, before either a normal quit or an updater restart.
 * @example if (await prepareForQuit()) app.quit()
 */
async function prepareForQuit(): Promise<boolean> {
  if (quitAllowed || !offlineEditor) return true
  if (quitPreparation) return quitPreparation
  const { controller, noteFiles } = offlineEditor
  quitPreparation = noteFiles
    .whenWritten()
    .then(async () => controller.shutdown())
    .then((saved) => {
      if (saved) {
        quitAllowed = true
        // Native updater shutdown closes windows before before-quit reaches cleanup.
        windowManager.allowWindowCloseForQuit()
      } else windowManager.showLiveEditor()
      return saved
    })
    .finally(() => {
      quitPreparation = null
    })
  return quitPreparation
}

/** Releases initialized managers after the editor has acknowledged durable shutdown.
 * Native before-quit calls this only after the flush gate succeeds.
 * @example cleanupForQuit()
 */
function cleanupForQuit(): void {
  void mcpOwner?.then((close) => close?.())
  // Stop performance monitoring first
  memoryProfiler.stopMonitoring()

  // Cleanup managers in reverse order of initialization
  // This ensures dependencies are available during cleanup

  // User-facing features (can fail without critical impact)
  for (const manager of [autoUpdater, oauthManager, deepLinkManager])
    manager?.cleanup()
  if (systemTrayManager) {
    systemTrayManager.setQuitting(true)
  }
  if (systemIntegrationErrorHandler) {
    systemIntegrationErrorHandler.handleAppQuit()
  }
  if (shortcutManager) {
    shortcutManager.cleanup()
  }
  if (notificationManager) {
    notificationManager.cleanup()
  }

  // Core window management
  if (windowStateManager) {
    windowStateManager.cleanup() // Saves window positions
  }
  if (windowManager) {
    windowManager.cleanup() // Closes all windows
  }

  // Final performance cleanup
  lazyLoadManager.cleanup()
  memoryProfiler.cleanup()
}

app.on('before-quit', (event) => {
  if (!quitAllowed && offlineEditor) {
    event.preventDefault()
    if (quitPending) return
    quitPending = true
    void prepareForQuit()
      .then((saved) => {
        quitPending = false
        if (saved) app.quit()
      })
      .catch(() => {
        quitPending = false
        windowManager.showLiveEditor()
      })
    return
  }
  cleanupForQuit()
})

/**
 * Decides whether a window's web contents may navigate or redirect to a URL.
 *
 * Exists so the `will-navigate` / `will-redirect` guard in the
 * `web-contents-created` handler stays flat: external documents must never
 * inherit the native preload capabilities of the bundled or login windows.
 *
 * @param contents - The web contents attempting to navigate.
 * @param navigationUrl - The destination URL.
 * @param isMainFrame - `false` for iframe requests reported by redirect events.
 * @returns `true` when the navigation may proceed, `false` when it must be blocked.
 * @example
 * isNavigationAllowed(editorContents, 'https://evil.example/') // => false
 */
function isNavigationAllowed(
  contents: WebContents,
  navigationUrl: string,
  isMainFrame: boolean | undefined,
): boolean {
  // Each bundled window may only stay on its own document (D5, EA16): identity, then exact path.
  if (contents === windowManager?.getLiveEditorWindow()?.webContents) {
    return isLocalEditorDocument(navigationUrl)
  }
  if (contents === windowManager?.getSettingsWindow()?.webContents) {
    return isLocalSettingsDocument(navigationUrl)
  }
  // Redirect events include iframe requests; Clerk's isolated frames do not receive preload APIs.
  if (isMainFrame === false) return true
  const dashboardOrigin =
    windowManager?.getDashboardOrigin() ??
    (isDev ? 'http://localhost:4991' : 'https://corelive.app')
  return (
    isTrustedDashboardNavigation(navigationUrl, dashboardOrigin) ||
    isTrustedClerkHandshake(navigationUrl, dashboardOrigin)
  )
}

/**
 * Web content security handler.
 *
 * This is a critical security boundary. Every web page (renderer process)
 * created by the app passes through here. We enforce strict security
 * policies to prevent:
 *
 * 1. Popup/popunder attacks
 * 2. Webview injection vulnerabilities
 * 3. Protocol handler exploits
 *
 * These handlers run for ALL web content, including:
 * - Login, LiveEditor and Settings windows
 * - Any webviews (if used)
 * - DevTools windows
 */
app.on('web-contents-created', (_event, contents: WebContents) => {
  /**
   * Prevent new window creation from web content.
   *
   * Why block this?
   * - Prevents popup ads/malware
   * - Stops potential phishing windows
   * - Maintains control over app's window management
   *
   * If legitimate popups are needed, implement them
   * through controlled IPC calls instead.
   */
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))

  contents.on('did-create-window', () => {
    // Defense-in-depth telemetry if a future Electron path creates a popup
    // despite the window-open handler above.
    log.warn('Blocked unexpected renderer-created window')
  })

  /**
   * Webview security hardening.
   *
   * Webviews can be attack vectors because they:
   * - Can load arbitrary content
   * - Might try to access Node.js APIs
   * - Could load malicious preload scripts
   *
   * We strip dangerous capabilities and enforce isolation.
   */
  contents.on(
    'will-attach-webview',
    (
      _event: ElectronEvent,
      webPreferences: Electron.WebPreferences,
      _params: Record<string, string>,
    ) => {
      // Remove preload scripts - they could contain malicious code
      delete webPreferences.preload

      // Enforce security settings
      webPreferences.nodeIntegration = false // No Node.js access
      webPreferences.contextIsolation = true // Isolate contexts
    },
  )

  // External documents must never inherit these windows' native preload capabilities.
  const guardNavigation = (
    event: ElectronEvent,
    navigationUrl: string,
    _isInPlace?: boolean,
    isMainFrame?: boolean,
  ): void => {
    if (!isNavigationAllowed(contents, navigationUrl, isMainFrame)) {
      event.preventDefault()
    }
  }
  contents.on('will-navigate', guardNavigation)
  contents.on('will-redirect', guardNavigation)
})
