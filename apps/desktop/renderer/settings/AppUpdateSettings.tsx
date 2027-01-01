'use client'

/**
 * @fileoverview Manual app-update controls for the Electron Settings page.
 *
 * Surfaces a "Check for updates" action when auto-update does not fire on its
 * own. The mounted Settings page polls the main process's current status;
 * update checks resolve only after the native check settles. A newer version has the same sentence
 * and the same button as in LiveEditor: **Download**, then **Restart**.
 *
 * @module components/electron/AppUpdateSettings
 */
import type { AppUpdate } from '@corelive/desktop-contract/app-update'
import { UPDATE_PROGRESS_PERCENT_MAX as UPDATE_DOWNLOAD_PROGRESS_MAX_PERCENT } from '@corelive/desktop-contract/constants'
import type { UpdaterStatus } from '@corelive/desktop-contract/ipc'
import { withStage } from '@corelive/desktop-contract/release-stage'
import { cn } from '@corelive/live-editor/cn'
import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { useMounted } from '@corelive/live-editor/hooks/use-mounted'
import { useUpdateEffect } from '@corelive/live-editor/hooks/use-update-effect'
import { Button } from '@corelive/live-editor/ui/button'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@corelive/live-editor/ui/card'
import { Progress } from '@corelive/live-editor/ui/progress'
import { Download, RefreshCw } from 'lucide-react'
import { useRef, useState, type ReactElement } from 'react'

import { UpdateButton } from '../UpdateButton'

import { log } from './lib/log'

interface AppUpdateSettingsProps {
  className?: string
}

/** User-facing copy derived from main-process updater status strings. */
function formatUpdaterStatus(rawMessage: string): string {
  if (rawMessage.startsWith('Checking for update')) {
    return 'Checking for updates…'
  }

  if (rawMessage === 'Update not available') {
    return "You're on the latest version."
  }

  if (rawMessage === 'Error in auto-updater') {
    return 'Could not check for updates. Try again in a moment.'
  }

  return rawMessage
}

/** Adds to the sentence of LiveEditor what there is room for here.
 * @param hasFailed - The download that somebody asked for has just stopped.
 * @example describeUpdate({ version: '0.38.0', step: 'ready', message: 'CoreLive 0.38.0 Alpha is ready', installsAtQuit: true }, false)
 * // => 'CoreLive 0.38.0 Alpha is ready. It also installs when you quit CoreLive.'
 */
function describeUpdate(
  { step, message, installsAtQuit }: AppUpdate,
  hasFailed: boolean,
): string {
  // Both end with an ellipsis, because they are still going on.
  if (step === 'downloading' || step === 'restarting') return message
  if (step === 'ready')
    return installsAtQuit
      ? `${message}. It also installs when you quit CoreLive.`
      : `${message}. macOS asks for a password when you click Restart.`
  return hasFailed ? `${message}. Try again in a moment.` : `${message}.`
}

/**
 * Settings card for manually checking and installing desktop app updates.
 *
 * @param props - Component props
 * @param props.className - Optional className forwarded to the Card
 * @returns Update settings card, or a desktop-only fallback
 * @example
 * <AppUpdateSettings />
 */
export const AppUpdateSettings = function AppUpdateSettings({
  className,
}: AppUpdateSettingsProps): ReactElement {
  const hasMounted = useMounted()
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const [manualCheckPending, setManualCheckPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({
    updateAvailable: false,
    updateDownloaded: false,
    downloadProgress: null,
    isChecking: false,
    message: null,
    update: null,
  })
  const status = useRef<HTMLParagraphElement>(null)
  const isChecking = manualCheckPending || updaterStatus.isChecking === true
  const { downloadProgress, update } = updaterStatus
  const isBusy = isChecking || downloadProgress !== null
  const statusMessage = isChecking
    ? formatUpdaterStatus('Checking for update...')
    : actionError
      ? actionError
      : update
        ? // The sentence names the phase once; the progress bar exposes changing percentages.
          describeUpdate(
            update,
            updaterStatus.message === 'Failed to download update',
          )
        : updaterStatus.message
          ? formatUpdaterStatus(updaterStatus.message)
          : null

  const hasFailed =
    !isChecking &&
    (actionError !== null ||
      (!update && updaterStatus.message === 'Error in auto-updater') ||
      updaterStatus.message === 'Failed to download update')

  // Clear an old action error only when native update work advances, not on identical polls.
  useUpdateEffect(() => {
    if (updaterStatus.isChecking || downloadProgress || update) {
      setActionError(null)
    }
  }, [updaterStatus.isChecking, downloadProgress?.percent, update?.message])

  useCycleEffect(() => {
    const updaterApi = window.settingsAPI?.updater
    const appApi = window.settingsAPI?.app
    if (!updaterApi || !appApi) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    void appApi
      .getVersion()
      .then((version) => {
        if (!cancelled) setAppVersion(version)
      })
      .catch((error: unknown) => {
        log.error('Failed to load app version:', error)
      })

    // Schedule the next read after this one settles, so IPC polls never overlap.
    const refreshStatus = async (): Promise<void> => {
      try {
        const status = await updaterApi.getStatus()
        if (!cancelled) setUpdaterStatus(status)
      } catch (error: unknown) {
        log.error('Failed to load updater status:', error)
        if (!cancelled) {
          // A failed read cannot invalidate an update already downloaded by the main process.
          setUpdaterStatus((current) => ({
            ...current,
            isChecking: false,
            message: 'Error in auto-updater',
          }))
        }
      } finally {
        if (!cancelled) timer = setTimeout(() => void refreshStatus(), 1000)
      }
    }
    void refreshStatus()
    return (): void => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [])

  /** Checks for an update when the Settings action runs, then reads its terminal native status.
   * @example await handleCheckForUpdates()
   */
  const handleCheckForUpdates = async (): Promise<void> => {
    const updaterApi = window.settingsAPI?.updater
    if (!updaterApi) return
    setActionError(null)
    setManualCheckPending(true)
    try {
      const succeeded = await updaterApi.checkForUpdates()
      // Preload returns false on IPC failure instead of rejecting.
      if (!succeeded) throw new Error('Update check failed')
      setUpdaterStatus(await updaterApi.getStatus())
    } catch (error: unknown) {
      log.error('Failed to check for updates:', error)
      // A successful status poll must not erase a failed manual request.
      setActionError(formatUpdaterStatus('Error in auto-updater'))
      setUpdaterStatus((current) => ({
        ...current,
        isChecking: false,
        message: 'Error in auto-updater',
      }))
    } finally {
      setManualCheckPending(false)
    }
  }

  /** Starts the download and shows it at once, before the next poll.
   * @example await handleDownload('0.38.0')
   */
  const handleDownload = async (version: string): Promise<void> => {
    const updaterApi = window.settingsAPI?.updater
    if (!updaterApi) return
    setActionError(null)
    try {
      await updaterApi.download(version)
      setUpdaterStatus(await updaterApi.getStatus())
    } catch (error: unknown) {
      log.error('Failed to start the download:', error)
      setActionError('Could not download the update. Try again.')
    }
  }

  /**
   * Restarts the app to apply a downloaded update package.
   */
  const handleRestartToUpdate = async (): Promise<void> => {
    const updaterApi = window.settingsAPI?.updater
    if (!updaterApi) return

    setActionError(null)
    try {
      if (!(await updaterApi.quitAndInstall())) {
        throw new Error('Update installation failed')
      }
    } catch (installError: unknown) {
      log.error('Failed to restart for update:', installError)
      // Keep the ready update available while reporting a failed restart attempt.
      setActionError('Could not restart CoreLive. Try again.')
    }
  }

  if (hasMounted && !window.settingsAPI?.updater) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-5 w-5" />
            App Updates
          </CardTitle>
          <CardDescription>
            Update controls are only available in the desktop application.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    // The "App Updates" card title collapsed into the Updates section <h2>
    // (design-review D1 flatten); the running-version line stays as a lead-in.
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="settings-action-row flex items-center justify-between gap-4">
        <p>
          {appVersion
            ? `You're running CoreLive ${withStage(appVersion)}.`
            : 'Check for the latest CoreLive release.'}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (!isBusy) void handleCheckForUpdates()
            }}
            // Turned off, it would lose the focus to the page.
            aria-disabled={isBusy}
            aria-busy={isChecking}
          >
            <RefreshCw
              className={cn(isChecking && 'animate-spin')}
              aria-hidden
            />

            {isChecking
              ? 'Checking…'
              : downloadProgress
                ? 'Downloading…'
                : 'Check for updates'}
          </Button>

          {update ? (
            <UpdateButton
              update={update}
              onDownload={() => void handleDownload(update.version)}
              onRestart={() => void handleRestartToUpdate()}
              onLeave={() => status.current?.focus()}
            />
          ) : null}
        </div>
      </div>

      {statusMessage ? (
        <p
          ref={status}
          // The focus waits here while Download turns into Restart.
          tabIndex={-1}
          className={
            hasFailed
              ? 'text-sm text-destructive outline-none'
              : 'text-sm text-muted-foreground outline-none'
          }
          role={hasFailed ? 'alert' : 'status'}
        >
          {statusMessage}
        </p>
      ) : null}

      {downloadProgress ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 type-small leading-5 text-muted-foreground">
            <span>Download progress</span>
            <span className="font-mono tabular-nums">
              {Math.round(downloadProgress.percent)}%
            </span>
          </div>
          <Progress
            value={downloadProgress.percent}
            max={UPDATE_DOWNLOAD_PROGRESS_MAX_PERCENT}
            aria-label="Update download progress"
            aria-valuenow={Math.round(downloadProgress.percent)}
          />
        </div>
      ) : null}
    </div>
  )
}
