import {
  UPDATE_PROGRESS_PERCENT_MAX,
  UPDATE_PROGRESS_PERCENT_MIN,
} from '@corelive/desktop-contract/constants'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest'

import { AutoUpdater, normalizeDownloadProgress } from '../AutoUpdater'
import { log } from '../logger'
import { MenuManager } from '../MenuManager'

type MockListener = (...args: unknown[]) => void

interface MockWindow {
  options: Record<string, unknown>
  destroy: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
  loadURL: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  once: ReturnType<typeof vi.fn>
  setIgnoreMouseEvents: ReturnType<typeof vi.fn>
  showInactive: ReturnType<typeof vi.fn>
  webContents: {
    executeJavaScript: ReturnType<typeof vi.fn>
    isDestroyed: ReturnType<typeof vi.fn>
    send: ReturnType<typeof vi.fn>
  }
}

const electronMocks = vi.hoisted(() => {
  const listeners: Record<string, MockListener[]> = {}
  const createdWindows: MockWindow[] = []

  const mockAutoUpdater = {
    logger: null as unknown,
    autoDownload: true,
    autoInstallOnAppQuit: true,
    on: vi.fn((eventName: string, listener: MockListener) => {
      listeners[eventName] = [...(listeners[eventName] ?? []), listener]
      return mockAutoUpdater
    }),
    emit: vi.fn((eventName: string, ...args: unknown[]) => {
      for (const listener of listeners[eventName] ?? []) listener(...args)
      return true
    }),
    removeAllListeners: vi.fn((eventName?: string) => {
      if (eventName) {
        delete listeners[eventName]
      } else {
        for (const key of Object.keys(listeners)) delete listeners[key]
      }
      return mockAutoUpdater
    }),
    checkForUpdatesAndNotify: vi.fn().mockResolvedValue(undefined),
    downloadUpdate: vi.fn().mockResolvedValue(undefined),
    quitAndInstall: vi.fn(),
  }

  const squirrelListeners = new Map<string, Set<MockListener>>()
  /** Electron's own autoUpdater, which hands the package to macOS. */
  const mockSquirrel = {
    on: vi.fn((eventName: string, listener: MockListener) => {
      const known = squirrelListeners.get(eventName) ?? new Set()
      squirrelListeners.set(eventName, known.add(listener))
      return mockSquirrel
    }),
    off: vi.fn((eventName: string, listener: MockListener) => {
      squirrelListeners.get(eventName)?.delete(listener)
      return mockSquirrel
    }),
    emit: (eventName: string, ...args: unknown[]): void => {
      for (const listener of squirrelListeners.get(eventName) ?? [])
        listener(...args)
    },
    checkForUpdates: vi.fn(),
    forget: (): void => squirrelListeners.clear(),
  }

  return {
    createdWindows,
    listeners,
    mockApp: { getName: () => 'CoreLive', relaunch: vi.fn(), quit: vi.fn() },
    mockAutoUpdater,
    mockSquirrel,
    mockShowMessageBox: vi.fn().mockResolvedValue({ response: 1 }),
  }
})

vi.mock('electron', () => ({
  app: electronMocks.mockApp,
  autoUpdater: electronMocks.mockSquirrel,
  BrowserWindow: vi.fn(function (options: Record<string, unknown>) {
    let destroyed = false
    const instance: MockWindow = {
      options,
      destroy: vi.fn(() => {
        destroyed = true
      }),
      isDestroyed: vi.fn(() => destroyed),
      loadURL: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
      once: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
      showInactive: vi.fn(),
      webContents: {
        executeJavaScript: vi.fn().mockResolvedValue(undefined),
        isDestroyed: vi.fn(() => false),
        send: vi.fn(),
      },
    }
    electronMocks.createdWindows.push(instance)
    return instance
  }),
  dialog: {
    showMessageBox: electronMocks.mockShowMessageBox,
  },
  screen: {
    getPrimaryDisplay: vi.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
  },
}))

vi.mock('electron-updater', () => ({
  autoUpdater: electronMocks.mockAutoUpdater,
}))

vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/**
 * Returns the native update-progress BrowserWindow created by AutoUpdater.
 * @returns Captured progress window mock.
 * @example
 * const progressWindow = getProgressWindow()
 */
function getProgressWindow(): MockWindow {
  const progressWindow = electronMocks.createdWindows[0]
  if (!progressWindow) {
    throw new Error('Expected native update progress window to be created')
  }
  return progressWindow
}

/** The server has a newer CoreLive, as a check finds it.
 * @example findUpdate('0.38.0')
 */
function findUpdate(version: string): void {
  electronMocks.mockAutoUpdater.emit('update-available', { version })
}

/** The package has arrived, and macOS has unpacked it and checked its signature.
 * @example await finishDownload('0.38.0')
 */
async function finishDownload(version: string): Promise<void> {
  electronMocks.mockAutoUpdater.emit('update-downloaded', { version })
  electronMocks.mockSquirrel.emit('update-downloaded')
  await settle()
}

/** Lets the answers of the library and of macOS arrive. */
const settle = async (): Promise<unknown> => vi.advanceTimersByTimeAsync(0)

describe('AutoUpdater download progress', () => {
  beforeEach(() => {
    electronMocks.mockSquirrel.forget()
    electronMocks.mockSquirrel.checkForUpdates.mockClear()
    electronMocks.mockAutoUpdater.autoInstallOnAppQuit = true
    electronMocks.createdWindows.length = 0
    electronMocks.mockShowMessageBox.mockClear()
    electronMocks.mockShowMessageBox.mockResolvedValue({ response: 1 })
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify
      .mockReset()
      .mockResolvedValue(undefined)
    electronMocks.mockAutoUpdater.autoDownload = true
    electronMocks.mockAutoUpdater.on.mockClear()
    electronMocks.mockAutoUpdater.emit.mockClear()
    electronMocks.mockAutoUpdater.removeAllListeners()
    electronMocks.mockAutoUpdater.removeAllListeners.mockClear()
    electronMocks.mockAutoUpdater.downloadUpdate.mockClear()
    electronMocks.mockAutoUpdater.downloadUpdate.mockResolvedValue(undefined)
    electronMocks.mockAutoUpdater.quitAndInstall.mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  // Value: protects=an update that waits for its restart; fails_when=the menu looks for updates again and loses it, or opens a dialog; seam=the page of Settings, which main opens.
  test('the menu leads to Settings and keeps the update that is ready', async () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('99.0.0')
    updater.startAvailableDownload()
    await finishDownload('99.0.0')
    const openUpdates = vi.fn()
    const menu = new MenuManager(
      async () => updater,
      undefined,
      undefined,
      undefined,
      undefined,
      openUpdates,
    ).createAppMenu()
    const item = Array.isArray(menu.submenu)
      ? menu.submenu.find((entry) => entry.label === 'Check for Updates...')
      : undefined

    // Act
    await (item?.click as () => Promise<void>)()

    // Assert
    expect(openUpdates).toHaveBeenCalledTimes(1)
    expect(updater.getUpdateStatus().updateDownloaded).toBe(true)
    expect(electronMocks.mockShowMessageBox).not.toHaveBeenCalled()
    expect(
      electronMocks.mockAutoUpdater.checkForUpdatesAndNotify,
    ).not.toHaveBeenCalled()
  })

  // Value: protects=the answer of "Check for Updates..." after the person went back to the note; fails_when=a failed check opens a dialog, which would take the keys.
  test('a check from the menu that fails opens no dialog, and Settings has the reason', async () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockRejectedValueOnce(
      new Error('Offline'),
    )
    const menu = new MenuManager(async () => updater).createAppMenu()
    const item = Array.isArray(menu.submenu)
      ? menu.submenu.find((entry) => entry.label === 'Check for Updates...')
      : undefined

    // Act
    await (item?.click as () => Promise<void>)()

    // Assert
    expect(electronMocks.mockShowMessageBox).not.toHaveBeenCalled()
    expect(updater.getUpdateStatus().message).toBe('Error in auto-updater')
  })

  // Value: protects="Check for Updates..." in the menu of a CoreLive outside Applications; fails_when=it reports a failed check instead of offering the move; no_claim=the dialog of the move, which applicationsFolder covers.
  test('the native app menu offers the move to Applications instead of a check that cannot help', async () => {
    // Arrange
    const offerMove = vi.fn(() => true)
    const openUpdates = vi.fn()
    const menu = new MenuManager(
      undefined,
      () => null,
      () => undefined,
      offerMove,
      undefined,
      openUpdates,
    ).createAppMenu()
    const item = Array.isArray(menu.submenu)
      ? menu.submenu.find((entry) => entry.label === 'Check for Updates...')
      : undefined

    // Act
    await (item?.click as () => Promise<void>)()

    // Assert
    expect(offerMove).toHaveBeenCalledTimes(1)
    expect(openUpdates).not.toHaveBeenCalled()
    expect(electronMocks.mockShowMessageBox).not.toHaveBeenCalled()
  })

  test('keeps active download progress when the native app menu checks again', async () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 42,
      bytesPerSecond: 1024,
      transferred: 42,
      total: 100,
      delta: 0,
    })
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockClear()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockImplementationOnce(
      async () => {
        electronMocks.mockAutoUpdater.emit('checking-for-update')
        return null
      },
    )
    const menu = new MenuManager(async () => updater).createAppMenu()
    const item = Array.isArray(menu.submenu)
      ? menu.submenu.find((entry) => entry.label === 'Check for Updates...')
      : undefined

    // Act
    await (item?.click as () => Promise<void>)()

    // Assert
    expect(updater.getUpdateStatus().downloadProgress?.percent).toBe(42)
    expect(
      electronMocks.mockAutoUpdater.checkForUpdatesAndNotify,
    ).not.toHaveBeenCalled()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockClear()
  })

  // Value: protects=the promise that nothing is downloaded without a press; fails_when=electron-updater downloads by itself after a check, as its default does.
  test('finding an update downloads nothing and opens no dialog', async () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    // electron-updater starts its automatic transfer after emitting update-available.
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockImplementationOnce(
      async () => {
        findUpdate('99.0.0')
        if (electronMocks.mockAutoUpdater.autoDownload) {
          await electronMocks.mockAutoUpdater.downloadUpdate()
        }
        return undefined
      },
    )

    // Act
    await vi.advanceTimersByTimeAsync(3000)

    // Assert
    expect(updater.getUpdateStatus().update).toEqual({
      version: '99.0.0',
      step: 'available',
      message: 'CoreLive 99.0.0 Alpha is available',
      installsAtQuit: true,
    })
    expect(electronMocks.mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled()
    expect(electronMocks.mockShowMessageBox).not.toHaveBeenCalled()
  })

  test('names the newer version for the menus once it is found, and nothing before', () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    const before = updater.getNewerVersion()

    // Act
    findUpdate('99.0.0')

    // Assert
    expect(before).toBeNull()
    expect(updater.getNewerVersion()).toBe('99.0.0')
  })

  test('keeps the manual update request pending until checking has finished', async () => {
    // Arrange
    const updater = new AutoUpdater()
    let resolveCheck: (value: undefined) => void = () => {}
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockReturnValueOnce(
      new Promise<undefined>((resolve) => {
        resolveCheck = resolve
      }),
    )
    let completed = false

    // Act
    const checking = updater.manualCheckForUpdates().then(() => {
      completed = true
    })
    await Promise.resolve()

    // Assert
    expect(completed).toBe(false)
    expect(updater.getUpdateStatus().isChecking).toBe(true)
    electronMocks.mockAutoUpdater.emit('update-not-available', {
      version: '0.24.0',
    })
    resolveCheck(undefined)
    await checking
    expect(updater.getUpdateStatus()).toEqual({
      updateAvailable: false,
      updateDownloaded: false,
      downloadProgress: null,
      isChecking: false,
      message: 'Update not available',
      update: null,
    })
    updater.cleanup()
  })

  // Value: protects=unpackaged checks finish with actionable status; fails_when=null leaves checking active or loses installed-app guidance; why_new=existing checks cover success and rejection only; seam=none
  test('finishes an unavailable update check with installed-app guidance', async () => {
    // Arrange
    const updater = new AutoUpdater()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockResolvedValueOnce(
      null,
    )

    // Act
    await updater.manualCheckForUpdates()

    // Assert
    expect(updater.getUpdateStatus()).toEqual({
      updateAvailable: false,
      updateDownloaded: false,
      downloadProgress: null,
      isChecking: false,
      message: 'Update checks are available in the installed app.',
      update: null,
    })
    updater.cleanup()
  })

  // Value: protects=active downloads survive manual and scheduled checks; fails_when=another check starts or progress is cleared during transfer; why_new=existing guard test covers only completed downloads; seam=none
  test('keeps an active download intact when manual and scheduled checks run', async () => {
    // Arrange
    const updater = new AutoUpdater()
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 42,
      bytesPerSecond: 1024,
      transferred: 42,
      total: 100,
      delta: 0,
    })
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockClear()

    // Act
    await updater.manualCheckForUpdates()
    updater.checkForUpdates()

    // Assert
    expect(
      electronMocks.mockAutoUpdater.checkForUpdatesAndNotify,
    ).not.toHaveBeenCalled()
    expect(updater.getUpdateStatus()).toMatchObject({
      updateDownloaded: false,
      isChecking: false,
      downloadProgress: {
        percent: 42,
        bytesPerSecond: 1024,
        transferred: 42,
        total: 100,
      },
    })
    updater.cleanup()
  })

  test('keeps a downloaded update installable instead of starting another network check', async () => {
    // Arrange
    const updater = new AutoUpdater()
    findUpdate('99.0.0')
    updater.startAvailableDownload()
    await finishDownload('99.0.0')
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockClear()

    // Act
    await updater.manualCheckForUpdates()
    updater.checkForUpdates()

    // Assert
    expect(
      electronMocks.mockAutoUpdater.checkForUpdatesAndNotify,
    ).not.toHaveBeenCalled()
    expect(updater.getUpdateStatus().updateDownloaded).toBe(true)
    await updater.quitAndInstall()
    expect(electronMocks.mockAutoUpdater.quitAndInstall).toHaveBeenCalledOnce()
    updater.cleanup()
  })

  test.each(['failed', 'rejected'] as const)(
    'a %s final writing save prevents an updater restart',
    async (outcome) => {
      // Arrange
      const updater = new AutoUpdater(async () => {
        if (outcome === 'rejected') throw new Error('Storage unavailable')
        return false
      })
      findUpdate('99.0.0')
      updater.startAvailableDownload()
      await finishDownload('99.0.0')

      // Act
      const restarted = await updater.quitAndInstall()

      // Assert
      expect(restarted).toBe(false)
      expect(
        electronMocks.mockAutoUpdater.quitAndInstall,
      ).not.toHaveBeenCalled()
      expect(updater.getUpdateStatus().updateDownloaded).toBe(true)
      expect(updater.getUpdateStatus().update?.message).toBe(
        'CoreLive did not restart',
      )
      updater.cleanup()
    },
  )

  test('keeps the restart action when a concurrent update check fails after a download completes', async () => {
    // Arrange
    const updater = new AutoUpdater()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockImplementationOnce(
      async () => {
        findUpdate('99.0.0')
        updater.startAvailableDownload()
        await finishDownload('99.0.0')
        electronMocks.mockAutoUpdater.emit('error', new Error('Offline'))
        throw new Error('Offline')
      },
    )

    // Act
    await expect(updater.manualCheckForUpdates()).rejects.toThrow('Offline')

    // Assert
    expect(updater.getUpdateStatus().updateDownloaded).toBe(true)
    expect(updater.getUpdateStatus().isChecking).toBe(false)
    updater.cleanup()
  })

  test('two presses on Download start one download', () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('99.0.0')

    // Act
    const answers = [
      updater.startAvailableDownload(),
      updater.startAvailableDownload(),
    ]

    // Assert
    expect(answers).toEqual([true, false])
    expect(electronMocks.mockAutoUpdater.downloadUpdate).toHaveBeenCalledOnce()
    expect(updater.getUpdateStatus().update?.message).toBe(
      'Downloading CoreLive 99.0.0 Alpha…',
    )
  })

  test('leaves the update check retryable after a rejected check without an error event', async () => {
    // Arrange
    const updater = new AutoUpdater()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockRejectedValueOnce(
      new Error('Update endpoint unavailable'),
    )

    // Act
    await expect(updater.manualCheckForUpdates()).rejects.toThrow(
      'Update endpoint unavailable',
    )

    // Assert
    expect(updater.getUpdateStatus()).toEqual({
      updateAvailable: false,
      updateDownloaded: false,
      downloadProgress: null,
      isChecking: false,
      message: 'Error in auto-updater',
      update: null,
    })
    updater.cleanup()
  })

  test('clamps raw electron-updater progress into the renderer payload range', () => {
    // Arrange + Act
    const overMax = normalizeDownloadProgress({
      percent: 140,
      bytesPerSecond: 10,
      transferred: 20,
      total: 30,
      delta: 0,
    })
    const underMin = normalizeDownloadProgress({
      percent: -12,
      bytesPerSecond: -1,
      transferred: -2,
      total: -3,
      delta: 0,
    })
    const invalidMetrics = normalizeDownloadProgress({
      percent: Number.NaN,
      bytesPerSecond: Number.NaN,
      transferred: Number.NaN,
      total: Number.NaN,
      delta: 0,
    })

    // Assert
    expect(overMax.percent).toBe(UPDATE_PROGRESS_PERCENT_MAX)
    expect(underMin.percent).toBe(UPDATE_PROGRESS_PERCENT_MIN)
    expect(underMin.bytesPerSecond).toBe(0)
    expect(underMin.transferred).toBe(0)
    expect(underMin.total).toBe(0)
    expect(invalidMetrics.percent).toBe(UPDATE_PROGRESS_PERCENT_MIN)
    expect(invalidMetrics.bytesPerSecond).toBe(0)
    expect(invalidMetrics.transferred).toBe(0)
    expect(invalidMetrics.total).toBe(0)
  })

  test('creates a passive native window on download-progress, sized to the primary display', () => {
    // Arrange: constructing AutoUpdater wires its `download-progress`
    // listener as a side effect; no main window exists (retired T18), so the
    // progress window is always positioned against the primary display.
    new AutoUpdater()

    // Act
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 42,
      bytesPerSecond: 1024,
      transferred: 42,
      total: 100,
      delta: 0,
    })

    // Assert
    const progressWindow = getProgressWindow()
    expect(progressWindow.options.frame).toBe(false)
    expect(progressWindow.options.transparent).toBe(true)
    expect(progressWindow.options.alwaysOnTop).toBe(true)
    expect(progressWindow.options.skipTaskbar).toBe(true)
    expect(progressWindow.options.focusable).toBe(false)
    expect(progressWindow.options.x).toBe(780)
    expect(progressWindow.options.y).toBe(870)
    expect(progressWindow.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(progressWindow.loadURL).toHaveBeenCalledWith(
      expect.stringMatching(/^data:text\/html;charset=utf-8,/),
    )
  })

  test('destroys the native progress window when the update is ready', async () => {
    // Arrange: constructing AutoUpdater wires its listeners as a side effect.
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('1.2.4')
    updater.startAvailableDownload()
    const progressWindow = getProgressWindow()

    // Act
    await finishDownload('1.2.4')

    // Assert
    expect(progressWindow.destroy).toHaveBeenCalledTimes(1)
  })

  test('destroys the native progress window during cleanup', () => {
    // Arrange
    const updater = new AutoUpdater()
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 42,
      bytesPerSecond: 1024,
      transferred: 42,
      total: 100,
      delta: 0,
    })
    const progressWindow = getProgressWindow()

    // Act
    updater.cleanup()

    // Assert
    expect(progressWindow.destroy).toHaveBeenCalledTimes(1)
    expect(
      electronMocks.mockAutoUpdater.removeAllListeners,
    ).toHaveBeenCalledWith('download-progress')
  })
})

describe('AutoUpdater steps of an update', () => {
  beforeEach(() => {
    electronMocks.mockSquirrel.forget()
    electronMocks.mockSquirrel.checkForUpdates.mockClear()
    electronMocks.mockAutoUpdater.autoInstallOnAppQuit = true
    electronMocks.mockApp.relaunch.mockClear()
    electronMocks.mockApp.quit.mockClear()
    electronMocks.createdWindows.length = 0
    electronMocks.mockShowMessageBox.mockClear()
    electronMocks.mockShowMessageBox.mockResolvedValue({ response: 1 })
    electronMocks.mockAutoUpdater.removeAllListeners()
    electronMocks.mockAutoUpdater.removeAllListeners.mockClear()
    electronMocks.mockAutoUpdater.downloadUpdate.mockClear()
    electronMocks.mockAutoUpdater.quitAndInstall.mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  test('checks for updates automatically only after a background launch gains a window', async () => {
    // Arrange
    const check = electronMocks.mockAutoUpdater.checkForUpdatesAndNotify
    check.mockClear()
    check.mockImplementationOnce(async () => {
      electronMocks.mockAutoUpdater.emit('update-available', {
        version: '1.2.4',
      })
    })
    const updater = new AutoUpdater(undefined, false)

    // Act: the app stays in the background past the normal startup check.
    await vi.advanceTimersByTimeAsync(3000)

    // Assert: status is readable without a network check.
    expect(updater.getUpdateStatus().updateAvailable).toBe(false)
    expect(check).not.toHaveBeenCalled()

    // Act: a person opens a window. Repeated activation leaves one schedule.
    updater.enableAutomaticChecks()
    updater.enableAutomaticChecks()
    await vi.advanceTimersByTimeAsync(3000)

    // Assert
    expect(check).toHaveBeenCalledOnce()
    expect(updater.getUpdateStatus().updateAvailable).toBe(true)
    updater.cleanup()
  })

  test('checking for updates explicitly works during a background launch', async () => {
    // Arrange
    const check = electronMocks.mockAutoUpdater.checkForUpdatesAndNotify
    check.mockClear()
    const updater = new AutoUpdater(undefined, false)

    // Act
    await updater.manualCheckForUpdates()

    // Assert
    expect(check).toHaveBeenCalledOnce()
    updater.cleanup()
  })

  // Value: protects=Issue 336, the keys of somebody who writes; fails_when=any step of an update opens a dialog again, which takes them.
  test('no step of an update opens a dialog', async () => {
    // Arrange
    const updater = new AutoUpdater(async () => false)
    onTestFinished(() => updater.cleanup())

    // Act
    findUpdate('0.38.0')
    updater.startAvailableDownload()
    await finishDownload('0.38.0')
    await updater.quitAndInstall()
    electronMocks.mockAutoUpdater.emit('error', new Error('Offline'))

    // Assert
    expect(electronMocks.mockShowMessageBox).not.toHaveBeenCalled()
  })

  // Value: protects=a restart that installs; fails_when=Restart is offered when only the file has arrived, so the note closes and macOS can still refuse the package.
  test('an update is ready only when macOS has checked the package', async () => {
    // Arrange
    const beforeInstall = vi.fn(async () => true)
    const updater = new AutoUpdater(beforeInstall)
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    updater.startAvailableDownload()

    // Act: the file is here, and macOS still works on it.
    electronMocks.mockAutoUpdater.emit('update-downloaded', {
      version: '0.38.0',
    })
    await settle()

    // Assert
    expect(updater.getUpdateStatus()).toMatchObject({
      updateDownloaded: false,
      update: { step: 'downloading' },
    })
    await expect(updater.quitAndInstall()).resolves.toBe(false)
    expect(beforeInstall).not.toHaveBeenCalled()

    // Act
    electronMocks.mockSquirrel.emit('update-downloaded')
    await settle()

    // Assert
    expect(updater.getUpdateStatus()).toMatchObject({
      updateDownloaded: true,
      downloadProgress: null,
      update: { step: 'ready', message: 'CoreLive 0.38.0 Alpha is ready' },
    })
    await expect(updater.quitAndInstall()).resolves.toBe(true)
    expect(electronMocks.mockAutoUpdater.quitAndInstall).toHaveBeenCalledOnce()
  })

  test.each(['the connection breaks', 'macOS refuses the package'] as const)(
    'when %s, the update can be downloaded again',
    async (reason) => {
      // Arrange
      let breakDownload!: (error: Error) => void
      let finishHandingOver!: () => void
      electronMocks.mockAutoUpdater.downloadUpdate.mockReturnValueOnce(
        new Promise<void>((resolve, reject) => {
          finishHandingOver = resolve
          breakDownload = reject
        }),
      )
      const updater = new AutoUpdater()
      onTestFinished(() => updater.cleanup())
      findUpdate('0.38.0')
      updater.startAvailableDownload()

      // Act
      if (reason === 'the connection breaks') {
        breakDownload(new Error('connection reset'))
      } else {
        electronMocks.mockAutoUpdater.emit('update-downloaded', {
          version: '0.38.0',
        })
        electronMocks.mockSquirrel.emit('error', new Error('code signature'))
        // The library has another copy of the file to make before it is done.
        await settle()
        expect(updater.startAvailableDownload()).toBe(false)
        finishHandingOver()
      }
      await settle()

      // Assert
      expect(updater.getUpdateStatus()).toMatchObject({
        updateDownloaded: false,
        downloadProgress: null,
        update: {
          step: 'available',
          message: 'CoreLive 0.38.0 Alpha was not downloaded',
        },
      })
      expect(updater.startAvailableDownload()).toBe(true)
      expect(
        electronMocks.mockAutoUpdater.downloadUpdate,
      ).toHaveBeenCalledTimes(2)
    },
  )

  // Value: protects=a line that stands still for days; fails_when=the check every four hours takes the known version away for a moment, or for good without a connection.
  test('an automatic check that fails changes nothing about a known update', async () => {
    // Arrange
    const onUpdate = vi.fn()
    const updater = new AutoUpdater(undefined, true, undefined, onUpdate)
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    onUpdate.mockClear()
    electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockImplementation(
      async () => {
        electronMocks.mockAutoUpdater.emit('checking-for-update')
        electronMocks.mockAutoUpdater.emit('error', new Error('Offline'))
        throw new Error('Offline')
      },
    )
    onTestFinished(() => {
      electronMocks.mockAutoUpdater.checkForUpdatesAndNotify.mockReset()
    })

    // Act
    await vi.advanceTimersByTimeAsync(3000)

    // Assert
    expect(updater.getUpdateStatus().update).toEqual({
      version: '0.38.0',
      step: 'available',
      message: 'CoreLive 0.38.0 Alpha is available',
      installsAtQuit: true,
    })
    expect(onUpdate).not.toHaveBeenCalled()
  })

  test('a version that the server took back is not offered any more', () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')

    // Act
    electronMocks.mockAutoUpdater.emit('update-not-available', {
      version: '0.37.0',
    })

    // Assert
    expect(updater.getUpdateStatus().update).toBeNull()
    expect(updater.startAvailableDownload()).toBe(false)
  })

  // Value: protects=the name of what gets installed; fails_when=a check that was still running finds a newer version during a download, and the next press downloads that one under the old name, or a version that the server took back; no_claim=the library, which downloads what its last check found.
  test.each([
    { answer: '0.39.0', offered: 'CoreLive 0.39.0 Alpha is available' },
    { answer: '0.38.0', offered: 'CoreLive 0.38.0 Alpha was not downloaded' },
    { answer: null, offered: undefined },
  ])(
    'after a failed download CoreLive offers what the server has now: $answer',
    async ({ answer, offered }) => {
      // Arrange
      const updater = new AutoUpdater()
      onTestFinished(() => updater.cleanup())
      findUpdate('0.38.0')
      updater.startAvailableDownload()

      // Act
      if (answer) findUpdate(answer)
      else
        electronMocks.mockAutoUpdater.emit('update-not-available', {
          version: '0.37.0',
        })
      expect(updater.getUpdateStatus()).toMatchObject({
        message: 'Downloading update: 0%',
        update: { message: 'Downloading CoreLive 0.38.0 Alpha…' },
      })
      electronMocks.mockSquirrel.emit('error', new Error('code signature'))
      await settle()

      // Assert
      expect(updater.getUpdateStatus().update?.message).toBe(offered)
    },
  )

  test('a press for a version that is not offered any more downloads nothing', () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    findUpdate('0.39.0')

    // Act
    const isStarted = updater.startAvailableDownload('0.38.0')

    // Assert
    expect(isStarted).toBe(false)
    expect(electronMocks.mockAutoUpdater.downloadUpdate).not.toHaveBeenCalled()
  })

  // Value: protects=the letters of somebody whose account may not change the app, as on a Mac of a school or after the move with a password; fails_when=macOS asks for the password as soon as the download ends, and the letters go into its field (seen in the virtual machine on 2027-01-01).
  test('without the right to change the app, macOS is asked only after the press on Restart', async () => {
    // Arrange
    const beforeInstall = vi.fn(async () => true)
    const updater = new AutoUpdater(
      beforeInstall,
      true,
      undefined,
      undefined,
      () => false,
    )
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    updater.startAvailableDownload()

    // Act: the file is here.
    electronMocks.mockAutoUpdater.emit('update-downloaded', {
      version: '0.38.0',
    })
    await settle()

    // Assert
    expect(electronMocks.mockAutoUpdater.autoInstallOnAppQuit).toBe(false)
    expect(electronMocks.mockSquirrel.checkForUpdates).not.toHaveBeenCalled()
    expect(updater.getUpdateStatus().update).toEqual({
      version: '0.38.0',
      step: 'ready',
      message: 'CoreLive 0.38.0 Alpha is ready',
      installsAtQuit: false,
    })

    // Act: the person does not give the password.
    const refused = updater.quitAndInstall()
    await settle()
    expect(electronMocks.mockSquirrel.checkForUpdates).toHaveBeenCalledOnce()
    electronMocks.mockSquirrel.emit('error', new Error('cancelled'))

    // Assert: nothing was closed, and the next press asks again.
    await expect(refused).resolves.toBe(false)
    expect(beforeInstall).not.toHaveBeenCalled()
    expect(updater.getUpdateStatus().update?.message).toBe(
      'CoreLive did not restart',
    )

    // Act
    const allowed = updater.quitAndInstall()
    await settle()
    electronMocks.mockSquirrel.emit('update-downloaded')

    // Assert
    await expect(allowed).resolves.toBe(true)
    expect(beforeInstall).toHaveBeenCalledOnce()
    expect(electronMocks.mockAutoUpdater.quitAndInstall).toHaveBeenCalledOnce()
  })

  // Value: protects=one answer for one restart; fails_when=a second press or an agent hears that the restart failed while it goes on, or saving starts twice.
  test('two presses on Restart are one restart, and the line says that it runs', async () => {
    // Arrange
    let finishSaving!: (isSaved: boolean) => void
    const beforeInstall = vi.fn(
      async () =>
        new Promise<boolean>((resolve) => {
          finishSaving = resolve
        }),
    )
    const updater = new AutoUpdater(beforeInstall)
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    updater.startAvailableDownload()
    await finishDownload('0.38.0')

    // Act
    const presses = [updater.quitAndInstall(), updater.quitAndInstall()]
    await settle()

    // Assert
    expect(updater.getUpdateStatus().update).toMatchObject({
      step: 'restarting',
      message: 'Restarting CoreLive…',
    })
    finishSaving(true)
    await expect(Promise.all(presses)).resolves.toEqual([true, true])
    expect(beforeInstall).toHaveBeenCalledOnce()
    expect(electronMocks.mockAutoUpdater.quitAndInstall).toHaveBeenCalledOnce()
  })

  // Value: protects=a CoreLive that stays as it is while nothing was closed; fails_when=an error of macOS during the saving starts CoreLive again although the writing could not be saved.
  test('an error of macOS while CoreLive still saves starts nothing again', async () => {
    // Arrange
    let finishSaving!: (isSaved: boolean) => void
    const updater = new AutoUpdater(
      async () =>
        new Promise<boolean>((resolve) => {
          finishSaving = resolve
        }),
    )
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')
    updater.startAvailableDownload()
    await finishDownload('0.38.0')

    // Act
    const restart = updater.quitAndInstall()
    await settle()
    electronMocks.mockSquirrel.emit('error', new Error('late'))
    finishSaving(false)

    // Assert
    await expect(restart).resolves.toBe(false)
    expect(electronMocks.mockApp.relaunch).not.toHaveBeenCalled()
    expect(electronMocks.mockApp.quit).not.toHaveBeenCalled()
  })

  // Value: protects=the × of the line in LiveEditor; fails_when=the same sentence comes back before the next start, or the next step stays silent, or the menu and Settings lose the update too.
  test('a sentence that was put away stays away until there is another one', async () => {
    // Arrange
    const updater = new AutoUpdater()
    onTestFinished(() => updater.cleanup())
    findUpdate('0.38.0')

    // Act
    updater.dismissLine('CoreLive 0.38.0 Alpha is available')
    findUpdate('0.38.0')

    // Assert
    expect(updater.getLine()).toBeNull()
    expect(updater.getUpdateStatus().update?.version).toBe('0.38.0')

    // Act: the person downloads it in Settings.
    updater.startAvailableDownload()
    await finishDownload('0.38.0')

    // Assert
    expect(updater.getLine()?.message).toBe('CoreLive 0.38.0 Alpha is ready')
  })

  // Value: protects=a note that is never closed for nothing; fails_when=macOS refuses after the writing was closed, and CoreLive stays open without a note that works.
  test.each(['at once', 'a moment later'] as const)(
    'when macOS refuses the restart %s, CoreLive opens again in the old version',
    async (moment) => {
      // Arrange
      if (moment === 'at once')
        electronMocks.mockAutoUpdater.quitAndInstall.mockImplementationOnce(
          () => {
            throw new Error('refused')
          },
        )
      const { argv } = process
      process.argv = [
        'CoreLive',
        '--corelive-mcp-background',
        '--user-data-dir=/tmp/qa',
      ]
      onTestFinished(() => {
        process.argv = argv
      })
      const updater = new AutoUpdater()
      onTestFinished(() => updater.cleanup())
      findUpdate('0.38.0')
      updater.startAvailableDownload()
      await finishDownload('0.38.0')

      // Act
      await updater.quitAndInstall()
      if (moment === 'a moment later')
        electronMocks.mockSquirrel.emit('error', new Error('refused'))

      // Assert
      // An agent had started this CoreLive without a window; the next one has to show the note.
      expect(electronMocks.mockApp.relaunch).toHaveBeenCalledExactlyOnceWith({
        args: ['--user-data-dir=/tmp/qa'],
      })
      expect(electronMocks.mockApp.quit).toHaveBeenCalledOnce()
    },
  )
})

/**
 * Decodes the HUD document a mocked progress window was loaded with.
 * @param progressWindow - A captured progress window mock.
 * @returns the HTML passed through the `data:` URL.
 */
function loadedHudHtml(progressWindow: MockWindow): string {
  const [url] = progressWindow.loadURL.mock.calls[0] ?? []
  if (typeof url !== 'string')
    throw new Error('Expected the HUD to load a data URL')
  return decodeURIComponent(url.slice('data:text/html;charset=utf-8,'.length))
}

describe('AutoUpdater download HUD theme (#214)', () => {
  beforeEach(() => {
    electronMocks.mockSquirrel.forget()
    electronMocks.mockSquirrel.checkForUpdates.mockClear()
    electronMocks.mockAutoUpdater.autoInstallOnAppQuit = true
    electronMocks.createdWindows.length = 0
    electronMocks.mockAutoUpdater.removeAllListeners()
    electronMocks.mockAutoUpdater.downloadUpdate.mockClear()
    electronMocks.mockAutoUpdater.downloadUpdate.mockResolvedValue(undefined)
    vi.mocked(log.warn).mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  test('opens the HUD on Download in the theme saved for the desktop', async () => {
    // Arrange
    const readThemePreference = vi.fn(() => 'harbor-dark')
    const updater = new AutoUpdater(async () => true, true, readThemePreference)

    // Act
    findUpdate('9.9.9')
    updater.startAvailableDownload()

    // Assert
    expect(electronMocks.createdWindows).toHaveLength(1)
    const hudHtml = loadedHudHtml(getProgressWindow())
    expect(hudHtml).toContain('--popover: oklch(0.235 0.014 250);')
    expect(hudHtml).toContain('--primary: oklch(0.7 0.135 250);')
    expect(readThemePreference).toHaveBeenCalledTimes(1)
    updater.cleanup()
  })

  test('keeps the HUD palette for the whole download even if the saved theme changes', async () => {
    // Arrange
    const readThemePreference = vi.fn(() => 'harbor-dark')
    const updater = new AutoUpdater(async () => true, true, readThemePreference)
    findUpdate('9.9.9')
    updater.startAvailableDownload()
    readThemePreference.mockReturnValue('cathedral-light')

    // Act
    for (const percent of [42, 75]) {
      electronMocks.mockAutoUpdater.emit('download-progress', {
        percent,
        bytesPerSecond: 1024,
        transferred: percent,
        total: 100,
        delta: 0,
      })
    }

    // Assert
    const progressWindow = getProgressWindow()
    expect(readThemePreference).toHaveBeenCalledTimes(1)
    expect(progressWindow.loadURL).toHaveBeenCalledTimes(1)
    expect(
      progressWindow.webContents.executeJavaScript,
    ).toHaveBeenLastCalledWith('window.__coreliveSetUpdateProgress?.(75)')
    expect(electronMocks.createdWindows).toHaveLength(1)
    updater.cleanup()
  })

  test('reads the current theme again for the next HUD after an error closes the first', async () => {
    // Arrange
    const readThemePreference = vi.fn(() => 'harbor-dark')
    const updater = new AutoUpdater(async () => true, true, readThemePreference)
    electronMocks.mockAutoUpdater.downloadUpdate.mockRejectedValueOnce(
      new Error('connection reset'),
    )
    findUpdate('9.9.9')
    updater.startAvailableDownload()
    await vi.advanceTimersByTimeAsync(0)
    readThemePreference.mockReturnValue('grove-light')

    // Act
    updater.startAvailableDownload()

    // Assert
    expect(electronMocks.createdWindows).toHaveLength(2)
    const [firstWindow, secondWindow] = electronMocks.createdWindows
    expect(firstWindow?.destroy).toHaveBeenCalledTimes(1)
    if (!secondWindow) throw new Error('Expected a second HUD')
    expect(loadedHudHtml(secondWindow)).toContain(
      '--popover: oklch(0.972 0.012 145);',
    )
    expect(readThemePreference).toHaveBeenCalledTimes(2)
    updater.cleanup()
  })

  test('paints the Default HUD and logs one diagnosable warning when the theme read throws', () => {
    // Arrange
    const updater = new AutoUpdater(
      async () => true,
      true,
      () => {
        throw new Error('snapshot unavailable')
      },
    )

    // Act
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 10,
      bytesPerSecond: 1024,
      transferred: 10,
      total: 100,
      delta: 0,
    })

    // Assert
    const hudHtml = loadedHudHtml(getProgressWindow())
    expect(hudHtml).toContain('--primary: oklch(0.205 0 0);')
    expect(hudHtml).toContain('@media (prefers-color-scheme: dark)')
    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn).toHaveBeenCalledWith(
      'UPDATE_HUD_THEME_READ_FAILED phase=create-window fallback=system: snapshot unavailable; the next HUD reads again',
    )
    updater.cleanup()
  })

  test('paints the Default HUD following the OS when constructed without a theme reader', () => {
    // Arrange
    const updater = new AutoUpdater(async () => true)

    // Act
    electronMocks.mockAutoUpdater.emit('download-progress', {
      percent: 10,
      bytesPerSecond: 1024,
      transferred: 10,
      total: 100,
      delta: 0,
    })

    // Assert
    const hudHtml = loadedHudHtml(getProgressWindow())
    expect(hudHtml).toContain('--primary: oklch(0.205 0 0);')
    expect(hudHtml).toContain('@media (prefers-color-scheme: dark)')
    expect(log.warn).not.toHaveBeenCalled()
    updater.cleanup()
  })
})
