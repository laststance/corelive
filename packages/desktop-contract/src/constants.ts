/**
 * @fileoverview Shared constants for the Electron main process.
 *
 * Why this module exists: the panel nav-watch ({@link WindowManager}) must compare a
 * panel's final navigated URL against Clerk's auth pages and ignore Chromium's
 * "intentionally aborted" load errors. Centralizing those strings, the magic
 * error code and the fixed window sizes keeps them out of {@link WindowManager} as
 * bare literals.
 *
 * @module electron/constants
 */

/**
 * Clerk sign-in route. Mirrors `proxy.ts`'s redirect target and
 * `NEXT_PUBLIC_CLERK_SIGN_IN_URL`. Hard-coded here because `NEXT_PUBLIC_*` vars
 * are renderer-time only and must not be read from the main process at runtime.
 */
const LOGIN_PATHNAME = '/login'

/** Clerk sign-up route. Mirrors `NEXT_PUBLIC_CLERK_SIGN_UP_URL`. */
const SIGN_UP_PATHNAME = '/sign-up'

/**
 * Pathnames that mean "the user is not yet authenticated" when a panel lands on
 * them. A panel that ends up here was redirected by `proxy.ts`, so the nav-watch
 * keeps it hidden and surfaces the login window instead of an empty panel.
 */
export const AUTH_PATHNAMES: readonly string[] = [
  LOGIN_PATHNAME,
  SIGN_UP_PATHNAME,
]

/**
 * The help on the website: where Help ▸ Documentation, Help in Settings, ⋯ ▸ Help in LiveEditor and the
 * agent tool `open_documentation` lead. Installed apps keep this address, so a redirect has to stay
 * if the help ever moves.
 */
export const DOCUMENTATION_URL = 'https://www.corelive.app/help'

/** The articles that the sections of Settings lead to. `check-help.ts` fails when the help does not have one. */
export const HELP_ARTICLES = [
  'dock-and-menu-bar',
  'theme-and-text',
  'keep-the-window',
  'open-from-any-app',
  'daily-lines',
  'categories',
  'ai-agents',
  'account',
] as const

export type HelpArticle = (typeof HELP_ARTICLES)[number]

/**
 * Chromium net error for an intentionally cancelled load (`net::ERR_ABORTED`).
 * It fires during the normal `/panel` → `/login` redirect chain, so the startup
 * nav-watch must NOT treat it as a real load failure.
 *
 * @see https://source.chromium.org/chromium/chromium/src/+/main:net/base/net_error_list.h
 */
export const ERR_ABORTED = -3

/**
 * Lowest HTTP status that means the origin answered with an error page. A 4xx/5xx
 * is a SUCCESSFUL navigation, so `did-fail-load` never fires and the status code
 * on `did-navigate` is the only signal a panel got an error page instead of the app.
 * Consumed by {@link WindowManager.createLoginWindow} and
 * {@link WindowManager.watchLiveEditorNavigation}.
 */
export const HTTP_ERROR_STATUS_MIN = 400

// ============================================================================
// Panel load-failure recovery (DT7)
// ============================================================================

/**
 * How many times a panel (login window or LiveEditor) silently retries a
 * failed main-frame load before surfacing the native recovery dialog. A
 * never-loaded ("dead") panel must self-heal across a brief offline/DNS/5xx
 * blip rather than stranding the user. Consumed by
 * {@link WindowManager.recoverPanelFromLoadFailure}.
 */
export const PANEL_LOAD_MAX_RETRIES: number = 3

/**
 * Base backoff before a panel reload retry; the delay scales linearly with
 * the attempt number (800 → 1600 → 2400 ms). Quick enough to ride out a brief
 * blip, backed off enough not to hammer a still-unreachable origin.
 */
export const PANEL_LOAD_RETRY_BASE_MS: number = 800

// ============================================================================
// Auto-update download progress window
// ============================================================================

/** Update-progress window width (transparent; the visible panel is centered). */
export const UPDATE_PROGRESS_WINDOW_WIDTH_PX = 360

/** Update-progress window height (transparent; the visible panel is centered). */
export const UPDATE_PROGRESS_WINDOW_HEIGHT_PX = 118

/** Distance from the bottom of the active work area for the progress window. */
export const UPDATE_PROGRESS_WINDOW_BOTTOM_OFFSET_PX = 92

/** Minimum percent emitted for update download progress. */
export const UPDATE_PROGRESS_PERCENT_MIN = 0

/** Maximum percent emitted for update download progress. */
export const UPDATE_PROGRESS_PERCENT_MAX = 100

// ============================================================================
// Opt-in debug mode (Issue #61 — DevTools / CDP in packaged builds)
// ============================================================================

/**
 * Chrome DevTools Protocol port opened when `CORELIVE_DEBUG` is set without an
 * explicit `CORELIVE_REMOTE_DEBUGGING_PORT`. 9222 is Chromium's conventional
 * remote-debugging port — the one `chrome://inspect` probes by default.
 */
export const DEFAULT_REMOTE_DEBUGGING_PORT = 9222

/** Lowest valid TCP port — lower bound when validating a user-supplied debug port. */
export const MIN_TCP_PORT = 1

/** Highest valid TCP port (16-bit unsigned max) — upper bound for the debug port. */
export const MAX_TCP_PORT = 65535

// ============================================================================
// Login window
// ============================================================================

/** Fixed width of the login window (`/login-shell`); not resizable, never persisted. */
export const LOGIN_WINDOW_WIDTH_PX = 300

/** Fixed height of the login window; fits the sign-in card below the native traffic lights. */
export const LOGIN_WINDOW_HEIGHT_PX = 400

// ============================================================================
// Persisted window geometry
// ============================================================================

/** Cap on a restored window width when its config carries no max of its own. */
export const WINDOW_STATE_MAX_WIDTH_PX = 2000

/** Cap on every restored window height; guards against absurd persisted geometry. */
export const WINDOW_STATE_MAX_HEIGHT_PX = 1500

// ============================================================================
// Settings popover window
// ============================================================================

/** Default width of the Settings tray popover: room for the sections beside their controls. */
export const SETTINGS_POPOVER_DEFAULT_WIDTH_PX = 740

/** Default height of the Settings tray popover. */
export const SETTINGS_POPOVER_DEFAULT_HEIGHT_PX = 680

/** The default sizes until version 0.33 and until 0.34. A config file with exactly one of them was never resized by hand. */
export const SETTINGS_POPOVER_OLD_DEFAULT_SIZES_PX = [
  { width: 360, height: 380 },
  { width: 640, height: 560 },
] as const

/** Minimum width the user can drag the Settings popover to. */
export const SETTINGS_POPOVER_MIN_WIDTH_PX = 320

/** Minimum height the user can drag the Settings popover to. */
export const SETTINGS_POPOVER_MIN_HEIGHT_PX = 300

/** Maximum width the user can drag the Settings popover to. */
export const SETTINGS_POPOVER_MAX_WIDTH_PX = 800

/** Maximum height the user can drag the Settings popover to. */
export const SETTINGS_POPOVER_MAX_HEIGHT_PX = 900

/** Debounce delay (ms) before persisting Settings popover size after a resize drag. */
export const SETTINGS_POPOVER_RESIZE_DEBOUNCE_MS = 200

// ============================================================================
// Shortcut opening sound
// ============================================================================

/** Config path shared by the main-process shortcut gate and the renderer setting. */
export const SHORTCUT_OPEN_SOUND_CONFIG_PATH =
  'behavior.shortcutOpenSoundEnabled'

/** Config path shared by the main-process player and the renderer sound picker. */
export const SHORTCUT_OPEN_SOUND_SELECTION_CONFIG_PATH =
  'behavior.shortcutOpenSoundSelection'

/** Fresh installs and legacy configs opt into the shortcut opening cue. */
export const DEFAULT_SHORTCUT_OPEN_SOUND_ENABLED = true

/** Ten bundled cues available for fixed playback or the default shuffled rotation. */
export const SHORTCUT_OPEN_SOUND_CUES = [
  {
    id: 'balanced-deep-thock',
    label: 'Deep',
    description: 'One low key press.',
    filename: '01-balanced-deep-thock.mp3',
  },
  {
    id: 'soft-double-thock',
    label: 'Soft, two taps',
    description: 'Two soft key presses.',
    filename: '02-soft-double-thock.mp3',
  },
  {
    id: 'typebar-over-thock',
    label: 'Typewriter',
    description: 'A typewriter key.',
    filename: '03-typebar-over-thock.mp3',
  },
  {
    id: 'velvet-capacitive-key',
    label: 'Quiet',
    description: 'A key press that is hardly heard.',
    filename: '04-velvet-capacitive-key.mp3',
  },
  {
    id: 'damped-enter-latch',
    label: 'Return key',
    description: 'The large return key of a keyboard.',
    filename: '05-damped-enter-latch.mp3',
  },
  {
    id: 'pbt-thock-metal-tick',
    label: 'Metal tick',
    description: 'A short key press with a metal sound.',
    filename: '06-pbt-thock-metal-tick.mp3',
  },
  {
    id: 'felted-office-thock',
    label: 'Office keyboard',
    description: 'A quiet key of an office keyboard.',
    filename: '07-felted-office-thock.mp3',
  },
  {
    id: 'walnut-desk-thock',
    label: 'Wooden desk',
    description: 'A key press on a wooden desk.',
    filename: '08-walnut-desk-thock.mp3',
  },
  {
    id: 'three-key-flourish',
    label: 'Three keys',
    description: 'Three quick key presses.',
    filename: '09-three-key-flourish.mp3',
  },
  {
    id: 'press-release-mechanism',
    label: 'Press and release',
    description: 'A key going down and up.',
    filename: '10-press-release-mechanism.mp3',
  },
] as const

/** Stable persisted identifier for one bundled shortcut-opening cue. */
export type ShortcutOpenSoundCueId =
  (typeof SHORTCUT_OPEN_SOUND_CUES)[number]['id']

/** Persisted picker value: rotate all cues or pin one exact sound. */
export type ShortcutOpenSoundSelection = 'shuffle' | ShortcutOpenSoundCueId

/** Fresh installs and legacy configs rotate all ten cues without an immediate repeat. */
export const DEFAULT_SHORTCUT_OPEN_SOUND_SELECTION: ShortcutOpenSoundSelection =
  'shuffle'

/**
 * Accepts only persisted shortcut-sound values backed by the bundled cue registry.
 * @param value - Untrusted config value loaded from disk or IPC.
 * @returns Whether the value is `shuffle` or one of the ten stable cue identifiers.
 * @example
 * isShortcutOpenSoundSelection('balanced-deep-thock') // => true
 * isShortcutOpenSoundSelection('legacy-cue') // => false
 */
export function isShortcutOpenSoundSelection(
  value: unknown,
): value is ShortcutOpenSoundSelection {
  if (value === DEFAULT_SHORTCUT_OPEN_SOUND_SELECTION) return true
  return SHORTCUT_OPEN_SOUND_CUES.some((cue) => cue.id === value)
}

/** macOS system audio player used so global shortcuts are not blocked by browser autoplay policy. */
export const MACOS_AUDIO_PLAYER_PATH = '/usr/bin/afplay'

/** Gentle `afplay` gain for the typewriter cue, expressed as a 0–1 ratio. */
export const SHORTCUT_OPEN_SOUND_VOLUME_RATIO = 0.55

/** Public subdirectory copied into Electron resources for the ten bundled cue files. */
export const SHORTCUT_OPEN_SOUND_ASSET_DIRECTORY = 'shortcut-opening'

// ============================================================================
// LiveEditor toggle shortcut slots
// ============================================================================

/**
 * Both LiveEditor toggle slots, in display order. Two shortcut ids share ONE
 * handler so LiveEditor is reachable from two different keys (e.g. a chord plus a
 * lone modifier); everything else — registration, conflict rollback, unregister
 * — is the existing per-id machinery. Lives here (not in `ShortcutManager`) so
 * `main.ts` can import it as a VALUE without eagerly loading the deferred
 * ShortcutManager module.
 */
export const LIVE_EDITOR_SHORTCUT_IDS = [
  'toggleLiveEditor',
  'toggleLiveEditorSecondary',
] as const

/** One of the two LiveEditor toggle slot ids. */
export type LiveEditorShortcutId = (typeof LIVE_EDITOR_SHORTCUT_IDS)[number]

// ============================================================================
// Native key-tap freeze-safety (#125)
// ============================================================================

/**
 * How long after a healthy `uIOhook.start()` the brick-proof launch latch waits
 * before clearing its on-disk marker (electron/utils/nativeTapLatch.ts). The
 * marker is armed just before `start()`; if the tap start crashes or wedges the
 * process within this window the clear-timer never runs, so the marker survives
 * to the next launch and blocks a re-arm (the brick loop). 5s comfortably covers
 * a near-immediate arming crash while keeping the false-block window (app killed
 * right after launch) small and one-click recoverable.
 */
export const NATIVE_TAP_STABILITY_WINDOW_MS = 5000

/** Maximum readiness requests before development startup fails. */
export const DEV_SERVER_MAX_ATTEMPTS = 30

/** Bound each readiness request so an unresponsive server cannot stall startup. */
export const DEV_SERVER_REQUEST_TIMEOUT_MS = 2000

/** Let Next.js finish compiling between development readiness requests. */
export const DEV_SERVER_RETRY_INTERVAL_MS = 1000

// ============================================================================
// Deep links
// ============================================================================

/**
 * Custom URL scheme LaunchServices routes to this app (`corelive://…`). Mirrors
 * `electron-builder.json` `protocols[0].schemes` and the dev Info.plist patch in
 * `electron/devProtocol.ts`; the web OAuth callback page builds its return URL
 * on it. Consumed by {@link DeepLinkManager} (boot claim) and {@link OAuthManager}
 * (re-claim right before the browser handoff).
 */
export const DEEP_LINK_PROTOCOL = 'corelive'

/**
 * Upper bound for one `osascript` LaunchServices call made by the dev runner
 * when it hands `corelive://` back to the installed app. A stalled call must
 * reject instead of keeping the runner alive after the dev Electron exited.
 */
export const LAUNCH_SERVICES_OSASCRIPT_TIMEOUT_MS = 5000

/** Search length accepted by Dashboard journal queries and macOS search links. */
export const COMPLETED_JOURNAL_SEARCH_MAX_LENGTH = 200
