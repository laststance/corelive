import { HELP_ARTICLES } from '@corelive/desktop-contract/constants'
import type { IPCChannel } from '@corelive/desktop-contract/ipc'
import { OFFLINE_IPC_ARGUMENT_SCHEMAS } from '@corelive/desktop-contract/offline-editor-api'
import { z } from 'zod'

import type { ConfigManager } from '../ConfigManager'

// Electron accelerator strings are short tokens like "CommandOrControl+Shift+B".
// 64 is generous and bounds memory/log noise from malformed payloads.
export const ShortcutAcceleratorSchema = z.string().max(64)
// Window dimension floor matches `WindowStateManager` minWidth/minHeight (320).
// Ceiling is loose enough for 8K displays but rejects runaway values.
export const LIVE_EDITOR_WINDOW_DIMENSION_MAX = 8192
export const LiveEditorWindowDimensionSchema = z
  .number()
  .min(320)
  .max(LIVE_EDITOR_WINDOW_DIMENSION_MAX)

const RENDERER_READABLE_LIVE_EDITOR_CONFIG_PATHS = new Set([
  'liveEditor.width',
  'liveEditor.height',
  'liveEditor.visibleOnAllWorkspaces',
  'liveEditor.alwaysOnTop',
  'liveEditor.hideOnAppSwitch',
  'liveEditor.opacity',
  'liveEditor.shortcut',
])

/** Allows generic renderer reads only for LiveEditor metadata so personal note text stays on its dedicated IPC channel.
 * @param path - Dot-notation config path requested by the renderer.
 * @returns Whether the generic `config-get` channel may read the path.
 * @example
 * isRendererReadableConfigPath('liveEditor.notes.1') // => false
 */
function isRendererReadableConfigPath(path: string): boolean {
  // Other config sections retain their existing generic getter behavior.
  if (!path.startsWith('liveEditor.')) return true
  return RENDERER_READABLE_LIVE_EDITOR_CONFIG_PATHS.has(path)
}

/**
 * Reads a setting for a window, which asks on the channel `config-get`.
 *
 * Notes from before the offline workspace still stand in `config.json`, and no window gets them: neither by their
 * own path nor inside the section `liveEditor`.
 *
 * @param config - The settings of this Mac.
 * @param path - Dot-separated path, such as `behavior.hideAppIcon`.
 * @param defaultValue - The answer when the path does not exist.
 * @returns The setting, or the default.
 * @throws When the path could lead to a note.
 * @example readConfigForWindow(config, 'liveEditor') // => { opacity: 0.8, … } without `notes`
 */
export function readConfigForWindow(
  config: ConfigManager,
  path: string,
  defaultValue?: unknown,
): unknown {
  // The schema of the channel refuses these paths already.
  if (!isRendererReadableConfigPath(path))
    throw new Error('LiveEditor note content requires its dedicated channel')
  const value = config.get(path, defaultValue)
  if (path !== 'liveEditor' || !value || typeof value !== 'object') return value
  const { notes: _notes, ...settings } = value as Record<string, unknown>
  return settings
}

const rendererReadableConfigPathSchema = z
  .string()
  .refine(
    isRendererReadableConfigPath,
    'LiveEditor note content requires its dedicated IPC channel',
  )

/**
 * Zod schemas for runtime validation of IPC `invoke` arguments at the main-process boundary.
 *
 * Each entry validates the arguments tuple (`ArgsOf<C>`) of a given channel.
 * The type is `Record<IPCChannel, z.ZodTypeAny>` — TypeScript rejects the file
 * if any channel defined in `IPCChannels` lacks a schema here. Adding a new
 * channel to `types/ipc.ts` without a schema is a compile error.
 *
 * Why validate at the main boundary:
 *   Renderer processes can be compromised (e.g., via XSS on the Dashboard shell).
 *   Trusting renderer-supplied payloads with DB/FS access is an OWASP-level risk.
 *   Electron's official security checklist item #17 requires validating IPC senders and payloads.
 *
 * @example
 *   // Void-arg channel
 *   'app-version': z.tuple([]),
 *   // Single-arg channel
 *   'config-get': z.tuple([z.string()]),
 *   // Tuple-arg channel (multiple positional args)
 *   'config-set': z.tuple([z.string(), z.unknown()]),
 */
export const IPC_ARG_SCHEMAS: Record<IPCChannel, z.ZodTypeAny> = {
  ...OFFLINE_IPC_ARGUMENT_SCHEMAS,
  'activity-card-input': z.tuple([]),
  // Scoped broker handlers validate the full discriminated result and sender themselves.
  'offline-auth-ready': z.tuple([]),
  'offline-auth-result': z.tuple([z.unknown()]),
  // ──────────────────────────────────────────────────────────────────────────
  // App (all void-arg)
  // ──────────────────────────────────────────────────────────────────────────
  'app-version': z.tuple([]),
  'app-place': z.tuple([]),
  'app-move': z.tuple([]),

  // ──────────────────────────────────────────────────────────────────────────
  // Configuration
  // ──────────────────────────────────────────────────────────────────────────
  'config-get': z.tuple([
    rendererReadableConfigPathSchema,
    z.unknown().optional(),
  ]),
  'config-set': z.tuple([z.string(), z.unknown()]),
  'config-open': z.tuple([]),

  // ──────────────────────────────────────────────────────────────────────────
  // Authentication
  // ──────────────────────────────────────────────────────────────────────────
  'auth-get-user': z.tuple([]),
  'auth-set-user': z.tuple([
    z
      .object({
        clerkId: z.string(),
        emailAddresses: z.array(z.string()).optional(),
        firstName: z.string().nullable().optional(),
      })
      .passthrough(),
  ]),
  'auth-logout': z.tuple([]),
  'auth-is-authenticated': z.tuple([]),
  'auth-sync-from-web': z.tuple([
    z
      .object({
        clerkId: z.string(),
        emailAddresses: z.array(z.string()).optional(),
        firstName: z.string().nullable().optional(),
      })
      .passthrough(),
  ]),

  // ──────────────────────────────────────────────────────────────────────────
  // OAuth
  // ──────────────────────────────────────────────────────────────────────────
  'oauth-start': z.tuple([z.string()]),
  'oauth-get-supported-providers': z.tuple([]),
  'oauth-cancel': z.tuple([z.string().nullable().optional()]),
  'oauth-get-pending-token': z.tuple([]),
  'oauth-clear-pending-token': z.tuple([]),

  // ──────────────────────────────────────────────────────────────────────────
  // Auto Updater (all void-arg)
  // ──────────────────────────────────────────────────────────────────────────
  'updater-check-for-updates': z.tuple([]),
  'updater-download': z.tuple([z.string().max(400)]),
  'updater-quit-and-install': z.tuple([]),
  'updater-line': z.tuple([]),
  'updater-dismiss-line': z.tuple([z.string().max(500)]),
  'updater-get-status': z.tuple([]),

  // ──────────────────────────────────────────────────────────────────────────
  // Settings
  // ──────────────────────────────────────────────────────────────────────────
  'settings:setHideAppIcon': z.tuple([z.boolean()]),
  'settings:setShowInMenuBar': z.tuple([z.boolean()]),
  'settings:setStartAtLogin': z.tuple([z.boolean()]),
  'settings:getLoginItemSettings': z.tuple([]),
  // Reset Settings popover to default size + re-anchor to tray; no arguments.
  'settings:resetPopoverSize': z.tuple([]),
  'settings:openDocumentation': z.tuple([z.enum(HELP_ARTICLES).nullable()]),
  'settings:close': z.tuple([]),
  'settings:lastSection': z.tuple([z.string().max(40).nullable()]),
  'settings:getChromeExtension': z.tuple([]),
  'settings:setChromeExtension': z.tuple([z.boolean()]),
  'settings:showChromeExtensionFolder': z.tuple([]),
  'agents:list': z.tuple([]),
  'agents:change': z.tuple([z.string().max(40), z.boolean()]),
  'agents:openInstallPage': z.tuple([z.string().max(40)]),
  'agents:copy': z.tuple([z.string().max(8192)]),

  // ──────────────────────────────────────────────────────────────────────────
  // LiveEditor
  // ──────────────────────────────────────────────────────────────────────────
  'live-editor-window-show': z.tuple([]),
  'live-editor-window-hide': z.tuple([]),
  // Opacity is clamped in main; we only validate the bounded range here.
  'live-editor-window-set-opacity': z.tuple([z.number().min(0).max(1)]),
  'live-editor-window-get-opacity': z.tuple([]),
  'live-editor-window-get-always-on-top': z.tuple([]),
  'live-editor-window-set-always-on-top': z.tuple([z.boolean()]),
  'live-editor-window-get-hide-on-app-switch': z.tuple([]),
  'live-editor-window-set-hide-on-app-switch': z.tuple([z.boolean()]),
  'live-editor-window-get-bounds': z.tuple([]),
  'live-editor-window-set-bounds': z.tuple([
    z.object({
      // x/y can be negative on multi-monitor setups (left/above primary display).
      x: z.number().finite(),
      y: z.number().finite(),
      width: LiveEditorWindowDimensionSchema,
      height: LiveEditorWindowDimensionSchema,
    }),
  ]),
  'live-editor-get-visible-on-all-workspaces': z.tuple([]),
  'live-editor-set-visible-on-all-workspaces': z.tuple([z.boolean()]),

  'live-editor-config-get-shortcut': z.tuple([]),
  'live-editor-config-set-shortcut': z.tuple([ShortcutAcceleratorSchema]),
  'live-editor-config-get-shortcut-secondary': z.tuple([]),
  'live-editor-config-set-shortcut-secondary': z.tuple([
    ShortcutAcceleratorSchema,
  ]),
}
