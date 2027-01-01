/**
 * @fileoverview Auto-Update Manager for Electron Application
 *
 * Manages automatic application updates using electron-updater.
 *
 * @module electron/AutoUpdater
 */

import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import {
  UPDATE_PROGRESS_PERCENT_MAX,
  UPDATE_PROGRESS_PERCENT_MIN,
  UPDATE_PROGRESS_WINDOW_BOTTOM_OFFSET_PX,
  UPDATE_PROGRESS_WINDOW_HEIGHT_PX,
  UPDATE_PROGRESS_WINDOW_WIDTH_PX,
} from '@corelive/desktop-contract/constants'
import type {
  UpdaterDownloadProgress,
  UpdaterStatus,
} from '@corelive/desktop-contract/ipc'
import type { OfflinePreferences } from '@corelive/desktop-contract/offline-workspace'
import {
  readThemeChoice,
  toStoredTheme,
} from '@corelive/live-editor/themes/choice'
import { app, BrowserWindow, screen, autoUpdater as squirrel } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ProgressInfo, UpdateInfo } from 'electron-updater'

import { log } from './logger'
import {
  buildUpdateProgressWindowHtml,
  buildUpdateProgressWindowUpdateScript,
} from './update-progress-window-html'

// ============================================================================
// Type Definitions
// ============================================================================

/**
 * Minimal logger interface expected by `electron-updater`.
 * We use our own `pino`-based logger to avoid relying on `electron-log` at runtime.
 */
interface UpdaterLogger {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
  debug: (...args: unknown[]) => void
}

/**
 * Keeps update progress values finite before they reach UI surfaces.
 * @param value - Raw numeric value from electron-updater.
 * @param min - Inclusive lower bound.
 * @param max - Inclusive upper bound.
 * @returns Finite number clamped between min and max.
 * @example
 * clampFiniteProgressValue(Number.NaN, 0, 100) // => 0
 */
function clampFiniteProgressValue(
  value: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/**
 * Keeps byte metrics non-negative before renderer IPC receives them.
 * @param value - Raw byte or speed metric from electron-updater.
 * @returns Finite non-negative metric, or 0 when the source is invalid.
 * @example
 * normalizeProgressMetric(-1) // => 0
 */
function normalizeProgressMetric(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, value)
}

/**
 * Converts electron-updater progress into the stable renderer/native shape.
 * @param progress - Raw electron-updater ProgressInfo payload.
 * @returns Clamped progress where percent is always in the inclusive 0-100 range.
 * @example
 * normalizeDownloadProgress({ percent: 140, bytesPerSecond: 1, transferred: 2, total: 3, delta: 0 })
 */
export function normalizeDownloadProgress(
  progress: ProgressInfo,
): UpdaterDownloadProgress {
  return {
    percent: clampFiniteProgressValue(
      progress.percent,
      UPDATE_PROGRESS_PERCENT_MIN,
      UPDATE_PROGRESS_PERCENT_MAX,
    ),
    bytesPerSecond: normalizeProgressMetric(progress.bytesPerSecond),
    transferred: normalizeProgressMetric(progress.transferred),
    total: normalizeProgressMetric(progress.total),
  }
}

// ============================================================================
// Auto Updater Class
// ============================================================================

/**
 * Finds, downloads and installs newer versions.
 *
 * It opens no dialog: one that comes by itself takes the keys of somebody who writes (#336). What it knows
 * stands in LiveEditor, in Settings and in the menus, and only a press there downloads or restarts.
 */
export class AutoUpdater {
  /** The newer version and how far it is, or null while none is known. */
  private update: AppUpdate | null = null

  /** The sentence that the person put away. */
  private dismissedMessage: string | null = null

  /** From the press on Restart until CoreLive is gone or stays open. */
  private isRestarting = false

  private isChecking = false

  private statusMessage: string | null = null

  /** Latest download progress, or null when no download is active */
  private downloadProgress: UpdaterDownloadProgress | null

  /** Native passive window that shows update download progress */
  private updateProgressWindow: BrowserWindow | null

  /** Initial check timeout reference for cleanup */
  private initialCheckTimeout: ReturnType<typeof setTimeout> | null = null

  /** Periodic check interval reference for cleanup */
  private periodicCheckInterval: ReturnType<typeof setInterval> | null = null

  /**
   * Creates the updater and schedules its checks. Constructed once by `main.ts`
   * in packaged builds only.
   * @param beforeInstall - Runs before quit-and-install; resolve `false` to cancel the install. After `true` the
   *   writing is closed, so CoreLive has to go.
   * @param scheduleAutomaticChecks - False keeps the updater quiet until someone asks for a check.
   * @param readThemePreference - Returns the raw stored desktop theme for the
   *   download HUD (#214). Contract: synchronous; called exactly once when a HUD
   *   is created (on Download), and again for the next HUD after one closes;
   *   later progress ticks never call it. Returning `undefined`, or throwing,
   *   paints the Default theme following the OS (a throw also logs
   *   `UPDATE_HUD_THEME_READ_FAILED`). Defaults to "no theme known".
   * @param onUpdate - Runs when the version, its step or its sentence changed, but not for the progress.
   * @example
   * new AutoUpdater(prepareForQuit, true, () =>
   *   readUpdateHudThemePreference(offlineEditor?.controller.getSnapshot()),
   *   showUpdate,
   * )
   */
  constructor(
    private readonly beforeInstall: () => Promise<boolean> = async () => true,
    scheduleAutomaticChecks = true,
    private readonly readThemePreference: () =>
      OfflinePreferences['theme'] | undefined = () => undefined,
    private readonly onUpdate: () => void = () => undefined,
  ) {
    this.downloadProgress = null
    this.updateProgressWindow = null

    // Type for pino logger methods that accept rest parameters
    type LogMethod = (...args: unknown[]) => void

    const updaterLogger: UpdaterLogger = {
      info: (...args) => (log.info as LogMethod)(...args),
      warn: (...args) => (log.warn as LogMethod)(...args),
      error: (...args) => (log.error as LogMethod)(...args),
      debug: (...args) => (log.debug as LogMethod)(...args),
    }
    autoUpdater.logger = updaterLogger
    // Only a press downloads; electron-updater would start right after the check.
    autoUpdater.autoDownload = false

    this.setupAutoUpdater()
    if (scheduleAutomaticChecks) this.enableAutomaticChecks()
  }

  /** Takes the next step of the update, and tells everybody who shows it.
   * @example this.setUpdate({ version: '0.38.0', step: 'ready', message: 'CoreLive 0.38.0 is ready' })
   */
  private setUpdate(update: AppUpdate | null): void {
    this.update = update
    this.onUpdate()
  }

  /**
   * Configures auto-updater event handlers for both manual and scheduled checks.
   */
  setupAutoUpdater(): void {
    autoUpdater.on('checking-for-update', () => {
      log.info('Checking for update...')
      this.logUpdaterStatus('Checking for update...')
    })

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      log.info('Update available', info)
      this.logUpdaterStatus('Update available')
      // One that is on its way is finished first, and a known version keeps its sentence.
      if (
        this.update &&
        (this.update.step !== 'available' ||
          this.update.version === info.version)
      )
        return
      this.setUpdate({
        version: info.version,
        step: 'available',
        message: `CoreLive ${info.version} is available`,
      })
    })

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      log.info('Update not available', info)
      this.logUpdaterStatus('Update not available')
      if (this.update?.step === 'available') this.setUpdate(null)
    })

    // Who asked for a check or a download gets the error from its promise. A known update stays as it is.
    autoUpdater.on('error', (err: Error) => {
      log.error('Error in auto-updater:', err)
    })

    autoUpdater.on('download-progress', (progressObj: ProgressInfo) => {
      const progress = normalizeDownloadProgress(progressObj)
      let logMessage = `Download speed: ${progressObj.bytesPerSecond}`
      logMessage += ` - Downloaded ${progressObj.percent}%`
      logMessage += ` (${progressObj.transferred}/${progressObj.total})`
      log.info(logMessage)
      this.sendDownloadProgress(progress)
      this.logUpdaterStatus(
        `Downloading update: ${Math.round(progress.percent)}%`,
      )
    })

    // The file has arrived. Squirrel, the updater of macOS, unpacks it now and checks its signature.
    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      log.info('Update downloaded', info)
      // The library downloads what its last check found, which can be newer than what was pressed for.
      if (this.update) this.update = { ...this.update, version: info.version }
      this.sendDownloadProgress({
        percent: UPDATE_PROGRESS_PERCENT_MAX,
        bytesPerSecond: this.downloadProgress?.bytesPerSecond ?? 0,
        transferred: this.downloadProgress?.total ?? 0,
        total: this.downloadProgress?.total ?? 0,
      })
    })
    squirrel.on('update-downloaded', this.onPackageChecked)
    squirrel.on('error', this.onSquirrelError)
  }

  /** Offers the restart. `quitAndInstall` of electron-updater waits for the same event, so from here on it works at once. */
  private readonly onPackageChecked = (): void => {
    this.clearDownloadProgress()
    this.logUpdaterStatus('Update downloaded')
    if (!this.update) return
    const { version } = this.update
    this.setUpdate({
      version,
      step: 'ready',
      message: `CoreLive ${version} is ready`,
    })
  }

  /** Squirrel could not take the package, or could not install it after the press on Restart. */
  private readonly onSquirrelError = (error: Error): void => {
    log.error('macOS refused the update:', error)
    if (this.isRestarting) this.openAgain()
    else this.failDownload()
  }

  /** Offers the download again, after the connection or the package was bad.
   * @example this.failDownload()
   */
  private failDownload(): void {
    if (this.update?.step !== 'downloading') return
    const { version } = this.update
    this.clearDownloadProgress()
    this.logUpdaterStatus('Failed to download update')
    this.setUpdate({
      version,
      step: 'available',
      message: `CoreLive ${version} was not downloaded`,
    })
  }

  /** Starts this version again when the new one could not be installed: the writing is saved and closed by now,
   * so a note that stayed open would take no letter.
   * @example this.openAgain()
   */
  private openAgain(): void {
    app.relaunch()
    app.quit()
  }

  /**
   * Starts automatic update checks when CoreLive opens in the foreground.
   * A background-only MCP launch keeps manual update actions available.
   * @example updater.enableAutomaticChecks()
   */
  enableAutomaticChecks(): void {
    if (this.periodicCheckInterval) return

    // Initial check after startup
    this.initialCheckTimeout = setTimeout(() => {
      this.checkForUpdates()
    }, 3000)

    // Periodic checks every 4 hours
    this.periodicCheckInterval = setInterval(
      () => {
        this.checkForUpdates()
      },
      4 * 60 * 60 * 1000,
    )
  }

  /**
   * Checks for available updates.
   */
  checkForUpdates(): void {
    if (this.isUnderWay()) return
    if (process.env.NODE_ENV === 'development') {
      log.info('Skipping update check in development mode')
      return
    }

    // Handle async rejection from electron-updater Promise
    void autoUpdater.checkForUpdatesAndNotify().catch((error) => {
      log.error('Failed to check for updates:', error)
      this.logUpdaterStatus('Error in auto-updater')
    })
  }

  /** True from the press on Download to the end of the update, when no check may disturb it.
   * @example if (this.isUnderWay()) return
   */
  private isUnderWay(): boolean {
    return (
      this.downloadProgress !== null ||
      (this.update !== null && this.update.step !== 'available')
    )
  }

  /** Starts the download that somebody pressed for in LiveEditor or Settings, or that an agent asked for, exactly once.
   * @returns False when no version waits for its download.
   * @example updater.startAvailableDownload()
   */
  startAvailableDownload(): boolean {
    if (this.update?.step !== 'available') return false
    const { version } = this.update
    this.setUpdate({
      version,
      step: 'downloading',
      message: `Downloading CoreLive ${version}…`,
    })
    this.sendDownloadProgress({
      percent: UPDATE_PROGRESS_PERCENT_MIN,
      bytesPerSecond: 0,
      transferred: 0,
      total: 0,
    })
    void autoUpdater.downloadUpdate().catch((error) => {
      log.error('Failed to download update:', error)
      this.failDownload()
    })
    return true
  }

  /** What the line of LiveEditor shows: the update, until its sentence was put away.
   * @example typedSend(window.webContents, 'updater-line-changed', updater.getLine())
   */
  getLine(): AppUpdate | null {
    return this.update?.message === this.dismissedMessage ? null : this.update
  }

  /** Puts the sentence of {@link getLine} away until CoreLive starts again. The next sentence is shown again.
   * @example updater.dismissLine()
   */
  dismissLine(): void {
    this.dismissedMessage = this.update?.message ?? null
    this.onUpdate()
  }

  /**
   * Stores native updater status for the Settings poll and writes the same line to the log.
   * Called by update events and manual checks.
   *
   * @param text - Status message to log.
   */
  logUpdaterStatus(text: string): void {
    this.statusMessage = text
    this.isChecking = text.startsWith('Checking for update')
    log.info(text)
  }

  /**
   * Broadcasts and displays update download progress while a package downloads.
   * @param progress - Normalized progress payload to show in native + renderer UI.
   * @returns Nothing; lost renderer/window updates are logged and ignored.
   * @example
   * updater.sendDownloadProgress({ percent: 42, bytesPerSecond: 1, transferred: 2, total: 4 })
   */
  private sendDownloadProgress(progress: UpdaterDownloadProgress): void {
    this.downloadProgress = progress
    // Native progress paints immediately; Settings reads the same payload through its status poll.
    this.showUpdateProgressWindow(progress)
  }

  /**
   * Reads the raw desktop theme for a HUD that is about to be created, so a
   * broken reader can never block the update window: a throw falls back to the
   * Default theme following the OS and logs one diagnosable warning.
   * @returns the stored theme, or `undefined` when none is known or the read failed.
   * @example
   * this.readHudThemePreference() // => 'harbor-dark' | undefined
   */
  private readHudThemePreference(): OfflinePreferences['theme'] | undefined {
    let themePreference: OfflinePreferences['theme'] | undefined
    try {
      themePreference = this.readThemePreference()
    } catch (error) {
      log.warn(
        `UPDATE_HUD_THEME_READ_FAILED phase=create-window fallback=system: ${
          error instanceof Error ? error.message : String(error)
        }; the next HUD reads again`,
      )
      return undefined
    }
    // A stored value the registry no longer knows still paints, as System; say so for debugging.
    if (
      themePreference !== undefined &&
      themePreference !== 'system' &&
      toStoredTheme(readThemeChoice(themePreference)) === 'system'
    ) {
      log.debug('Unknown theme preference for the update HUD, using System')
    }
    return themePreference
  }

  /**
   * Opens or updates the passive native progress window.
   * @param progress - Normalized progress payload to paint.
   * @returns Nothing; window creation is skipped only when Electron cannot build it.
   * @example
   * updater.showUpdateProgressWindow({ percent: 10, bytesPerSecond: 1, transferred: 1, total: 10 })
   */
  private showUpdateProgressWindow(progress: UpdaterDownloadProgress): void {
    if (!this.updateProgressWindow || this.updateProgressWindow.isDestroyed()) {
      // No main window to match a display to (retired T18) — the primary
      // display is the only anchor left.
      const { workArea } = screen.getPrimaryDisplay()
      const x = Math.round(
        workArea.x + (workArea.width - UPDATE_PROGRESS_WINDOW_WIDTH_PX) / 2,
      )
      const y = Math.round(
        workArea.y +
          workArea.height -
          UPDATE_PROGRESS_WINDOW_HEIGHT_PX -
          UPDATE_PROGRESS_WINDOW_BOTTOM_OFFSET_PX,
      )

      this.updateProgressWindow = new BrowserWindow({
        width: UPDATE_PROGRESS_WINDOW_WIDTH_PX,
        height: UPDATE_PROGRESS_WINDOW_HEIGHT_PX,
        x,
        y,
        show: false,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        focusable: false,
        alwaysOnTop: true,
        acceptFirstMouse: false,
        backgroundColor: '#00000000',
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          devTools: false,
        },
      })
      this.updateProgressWindow.setIgnoreMouseEvents(true)
      this.updateProgressWindow.on('closed', () => {
        this.updateProgressWindow = null
      })
      this.updateProgressWindow.once('ready-to-show', () => {
        if (
          this.updateProgressWindow &&
          !this.updateProgressWindow.isDestroyed()
        ) {
          this.updateProgressWindow.showInactive()
        }
      })
      // The theme is fixed per HUD: read once here, never on later ticks.
      const themePreference = this.readHudThemePreference()
      void this.updateProgressWindow
        .loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(
            buildUpdateProgressWindowHtml(progress, themePreference),
          )}`,
        )
        .catch((error: unknown) => {
          log.debug('Failed to load native update progress window:', error)
        })
      return
    }

    void this.updateProgressWindow.webContents
      .executeJavaScript(buildUpdateProgressWindowUpdateScript(progress))
      .catch((error: unknown) => {
        log.debug('Failed to update native update progress window:', error)
      })
  }

  /**
   * Destroys the passive native progress window if it exists.
   * @returns Nothing; safe to call repeatedly.
   * @example
   * updater.closeUpdateProgressWindow()
   */
  private closeUpdateProgressWindow(): void {
    if (!this.updateProgressWindow) return
    if (!this.updateProgressWindow.isDestroyed()) {
      this.updateProgressWindow.destroy()
    }
    this.updateProgressWindow = null
  }

  /**
   * Clears active download state and removes the passive native progress UI.
   * @returns Nothing; used by no-update, error, failed-download, and cleanup paths.
   * @example
   * updater.clearDownloadProgress()
   */
  private clearDownloadProgress(): void {
    this.downloadProgress = null
    this.closeUpdateProgressWindow()
  }

  /**
   * Completes a manual update check before the Settings IPC request resolves.
   * The handler in main calls this when the user checks for updates.
   * @throws When the update service fails, after restoring retryable status.
   * @example await updater.manualCheckForUpdates()
   */
  async manualCheckForUpdates(): Promise<void> {
    // The renderer can continue showing progress or Restart without another network request.
    if (this.isUnderWay()) return
    this.logUpdaterStatus('Checking for update...')
    try {
      const result = await autoUpdater.checkForUpdatesAndNotify()
      // Unpackaged apps cannot perform the installed app's update check.
      if (result === null) {
        this.logUpdaterStatus(
          'Update checks are available in the installed app.',
        )
      }
    } catch (error) {
      log.error('Failed to manually check for updates:', error)
      this.logUpdaterStatus('Error in auto-updater')
      throw error
    } finally {
      this.isChecking = false
    }
  }

  /**
   * Saves everything, then installs the update and opens CoreLive again.
   * LiveEditor, Settings and agents call it.
   * @returns False when CoreLive stays open, because no update is ready or the writing could not be saved.
   */
  async quitAndInstall(): Promise<boolean> {
    if (this.update?.step !== 'ready' || this.isRestarting) return false
    this.isRestarting = true
    const isSaved = await this.beforeInstall().catch(() => false)
    if (!isSaved) {
      this.isRestarting = false
      log.error('Could not safely prepare writing for the update restart')
      this.setUpdate({
        ...this.update,
        message: 'CoreLive did not restart',
      })
      return false
    }
    try {
      autoUpdater.quitAndInstall()
    } catch (error) {
      log.error('Failed to install the update:', error)
      this.openAgain()
    }
    return true
  }

  /**
   * Get update status.
   *
   * @returns Current update status
   */
  getUpdateStatus(): UpdaterStatus {
    return {
      updateAvailable: this.update !== null,
      updateDownloaded: this.update?.step === 'ready',
      downloadProgress: this.downloadProgress,
      isChecking: this.isChecking,
      message: this.statusMessage,
      update: this.update,
    }
  }

  /**
   * Cleans up timers, event listeners, and resources.
   *
   * Call this when disposing the AutoUpdater to prevent memory leaks.
   */
  cleanup(): void {
    // Clear timers
    if (this.initialCheckTimeout) {
      clearTimeout(this.initialCheckTimeout)
      this.initialCheckTimeout = null
    }
    if (this.periodicCheckInterval) {
      clearInterval(this.periodicCheckInterval)
      this.periodicCheckInterval = null
    }

    // Remove all event listeners registered on autoUpdater
    autoUpdater.removeAllListeners('checking-for-update')
    autoUpdater.removeAllListeners('update-available')
    autoUpdater.removeAllListeners('update-not-available')
    autoUpdater.removeAllListeners('error')
    autoUpdater.removeAllListeners('download-progress')
    autoUpdater.removeAllListeners('update-downloaded')
    // Only its own: electron-updater listens to Squirrel too.
    squirrel.off('update-downloaded', this.onPackageChecked)
    squirrel.off('error', this.onSquirrelError)

    this.closeUpdateProgressWindow()

    // Reset status flags
    this.update = null
    this.downloadProgress = null
    this.isChecking = false
    this.statusMessage = null
  }
}
