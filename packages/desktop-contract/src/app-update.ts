/**
 * A newer CoreLive that was found, in the words that the person reads.
 *
 * Main owns it (`electron/AutoUpdater.ts`). The line above the save line of LiveEditor, Settings ▸ General
 * and the menus show it.
 */
export interface AppUpdate {
  version: string
  /** `downloading` lasts until macOS has checked the package, so a restart in `ready` can install it at once. */
  step: 'available' | 'downloading' | 'ready' | 'restarting'
  /** One sentence without its full stop, such as "CoreLive 0.38.0 Alpha is available", or what just went wrong. */
  message: string
  /** False when macOS asks for a password to change the app. Then only Restart installs the update. */
  installsAtQuit: boolean
}

/** What LiveEditor may ask main about an update. Nothing is downloaded and nothing restarts without these calls. */
export interface AppUpdateAPI {
  /** The update, or null when there is none or the person has put its sentence away. */
  read: () => Promise<AppUpdate | null>
  /** Downloads the version that the person saw; false when main offers another one by now. */
  download: (version: string) => Promise<boolean>
  /** Saves everything, then installs and opens CoreLive again. False when it stays open. */
  restart: () => Promise<boolean>
  /** Puts a sentence away until CoreLive starts again. Another sentence is shown again. */
  dismiss: (message: string) => Promise<void>
  onChanged: (listener: (update: AppUpdate | null) => void) => () => void
}
