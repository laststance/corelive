/**
 * @fileoverview Settings popover resize + persist + reset-to-default tests.
 *
 * Locks the contract that the Settings popover:
 * - Opens with `resizable: true` and enforced min/max constraints.
 * - Reads persisted width/height from ConfigManager (clamped on bad values).
 * - Debounces resize events and calls `configManager.update` after 200 ms.
 * - Does NOT persist before the debounce fires or after window close.
 * - Skips the blur→hide when the user is dragging a resize edge (`will-resize`).
 * - Clears the debounce timer and resets the resizing flag on `closed`.
 * - `resetSettingsPopoverSize()` writes defaults to config and calls `setBounds`.
 *
 * Triggered when: `pnpm test:electron` (Vitest).
 *
 * @example
 *   pnpm test:electron -- WindowManager.settings-resize
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Spy = ReturnType<typeof vi.fn>

/** BrowserWindow surface touched by createSettingsWindow / resetSettingsPopoverSize. */
interface MockBrowserWindow {
  isDestroyed: Spy
  setVisibleOnAllWorkspaces: Spy
  setMaximizable: Spy
  setOpacity: Spy
  loadURL: Spy
  show: Spy
  focus: Spy
  on: Spy
  once: Spy
  getSize: Spy
  setBounds: Spy
  hide: Spy
  webContents: { on: Spy; isDestroyed: Spy; getURL: Spy; send: Spy }
}

/** Captured window plus its constructor options. */
interface CapturedWindow {
  win: MockBrowserWindow
  options: Record<string, unknown>
  /** Map of event-name → all registered handlers, filled by `on()`. */
  handlers: Record<string, ((...args: unknown[]) => void)[]>
}

const capturedWindows: CapturedWindow[] = []

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(function (options: Record<string, unknown>) {
    const handlers: Record<string, ((...args: unknown[]) => void)[]> = {}

    const win: MockBrowserWindow = {
      isDestroyed: vi.fn(() => false),
      setVisibleOnAllWorkspaces: vi.fn(),
      setMaximizable: vi.fn(),
      setOpacity: vi.fn(),
      loadURL: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      hide: vi.fn(),
      getSize: vi.fn(() => [360, 380]),
      setBounds: vi.fn(),
      once: vi.fn(),
      on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        if (!handlers[event]) handlers[event] = []
        handlers[event].push(handler)
      }),
      webContents: {
        on: vi.fn(),
        isDestroyed: vi.fn(() => false),
        getURL: vi.fn(() => 'corelive-editor://app/settings.html'),
        send: vi.fn(),
      },
    }
    capturedWindows.push({ win, options, handlers })
    return win
  }),
  nativeTheme: { shouldUseDarkColors: false },
  screen: {
    getPrimaryDisplay: vi.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
    getDisplayNearestPoint: vi.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
    getDisplayMatching: vi.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    })),
  },
}))

vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

import type { ConfigManager } from '../ConfigManager'
import { WindowManager } from '../WindowManager'

const SERVER_URL = 'https://corelive.app'

/**
 * Builds a ConfigManager stub with observable `get` and `update` spies.
 *
 * @param values - Initial dot-path values returned by `get`.
 * @returns The stub plus observable spies.
 */
function createConfigStub(values: Record<string, unknown> = {}): {
  configManager: ConfigManager
  get: Spy
  update: Spy
} {
  const store: Record<string, unknown> = { ...values }
  const get = vi.fn((key: string, fallback?: unknown) =>
    key in store ? store[key] : fallback,
  )
  const update = vi.fn((updates: Record<string, unknown>) => {
    Object.assign(store, updates)
    return true
  })
  const configManager = {
    get,
    update,
    getSection: vi.fn(() => ({})),
  } as unknown as ConfigManager
  return { configManager, get, update }
}

/** Fire a captured event on the given window by name. */
function fireEvent(
  captured: CapturedWindow,
  eventName: string,
  ...args: unknown[]
): void {
  const handlerList = captured.handlers[eventName] ?? []
  for (const handler of handlerList) {
    handler(...args)
  }
}

beforeEach(() => {
  capturedWindows.length = 0
  vi.useFakeTimers()
})

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('createSettingsWindow — resize options', () => {
  test('opens with resizable: true so the user can drag the window edge', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.resizable).toBe(true)
  })

  test('applies min/max width/height constraints', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.minWidth).toBe(320)
    expect(captured.options.minHeight).toBe(300)
    expect(captured.options.maxWidth).toBe(800)
    expect(captured.options.maxHeight).toBe(900)
  })

  test("opens at the user's last-saved size", () => {
    // Arrange
    const { configManager, get } = createConfigStub({
      'settingsPopover.width': 500,
      'settingsPopover.height': 600,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert — opens at the persisted size
    expect(captured.options.width).toBe(500)
    expect(captured.options.height).toBe(600)
    // ConfigManager.get was called for both dimensions
    expect(get).toHaveBeenCalledWith('settingsPopover.width', 740)
    expect(get).toHaveBeenCalledWith('settingsPopover.height', 680)
  })

  // Value: protects=people who never resized Settings get room for the sections; fails_when=the size of the old default stays in their file; no_claim=a size that somebody dragged to exactly 360×380.
  test.each([
    [360, 380],
    [640, 560],
  ])(
    'opens at the new default size when the file still holds the old default of %i by %i',
    (width, height) => {
      // Arrange
      const { configManager } = createConfigStub({
        'settingsPopover.width': width,
        'settingsPopover.height': height,
      })
      const windowManager = new WindowManager(SERVER_URL, configManager)

      // Act
      windowManager.createSettingsWindow()

      // Assert
      expect(capturedWindows[0]?.options).toMatchObject({
        width: 740,
        height: 680,
      })
    },
  )

  // Value: protects=a size that somebody chose; fails_when=one side that equals the old default resets both; no_claim=none beyond protects.
  test('keeps a chosen height beside the old default width', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': 360,
      'settingsPopover.height': 700,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()

    // Assert
    expect(capturedWindows[0]?.options).toMatchObject({
      width: 360,
      height: 700,
    })
  })

  test('uses default size (740×680) when configManager is absent', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.width).toBe(740)
    expect(captured.options.height).toBe(680)
  })

  test('clamps an oversized persisted width to MAX (800)', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': 99999,
      'settingsPopover.height': 380,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.width).toBe(800)
  })

  test('resets NaN persisted width to default (740)', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': NaN,
      'settingsPopover.height': 380,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.width).toBe(740)
  })

  test('resets zero persisted width to default (740)', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': 0,
      'settingsPopover.height': 380,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.width).toBe(740)
  })

  test('clamps an oversized persisted height to MAX (900)', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': 360,
      'settingsPopover.height': 99999,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.height).toBe(900)
  })

  test('resets negative persisted height to default (680)', () => {
    // Arrange
    const { configManager } = createConfigStub({
      'settingsPopover.width': 360,
      'settingsPopover.height': -100,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.height).toBe(680)
  })
})

describe('createSettingsWindow — resize persistence (debounce)', () => {
  test('does not persist before the user stops dragging for 200 ms', () => {
    // Arrange
    const { configManager, update } = createConfigStub()
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act: fire resize event and advance only 100ms (half of debounce)
    fireEvent(captured, 'resize')
    vi.advanceTimersByTime(100)

    // Assert
    expect(update).not.toHaveBeenCalled()
  })

  test('persists the resized dimensions 200 ms after the user stops dragging', () => {
    // Arrange
    const { configManager, update } = createConfigStub()
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Stub getSize to return a resized value
    captured.win.getSize.mockReturnValue([450, 500])

    // Act
    fireEvent(captured, 'resize')
    vi.advanceTimersByTime(200)

    // Assert — single batched update with both dimensions
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith({
      'settingsPopover.width': 450,
      'settingsPopover.height': 500,
    })
  })

  test('writes only one persist call when the user resizes rapidly', () => {
    // Arrange
    const { configManager, update } = createConfigStub()
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    captured.win.getSize.mockReturnValue([500, 600])

    // Act: fire five resize events with only 50ms between each
    for (let i = 0; i < 5; i++) {
      fireEvent(captured, 'resize')
      vi.advanceTimersByTime(50)
    }
    // Now let the debounce fire
    vi.advanceTimersByTime(200)

    // Assert: only one update despite five events
    expect(update).toHaveBeenCalledTimes(1)
  })
})

test('only hiding the native Settings window ends the current Settings visit', () => {
  // Arrange
  const windowManager = new WindowManager(SERVER_URL)
  windowManager.createSettingsWindow()
  const captured = capturedWindows[0]
  if (!captured) throw new Error('Expected a settings window to be created')

  // Act
  fireEvent(captured, 'will-resize')
  fireEvent(captured, 'blur')

  // Assert
  expect(captured.win.hide).not.toHaveBeenCalled()
  expect(captured.win.webContents.send).not.toHaveBeenCalled()

  // Act
  fireEvent(captured, 'hide')

  // Assert
  expect(captured.win.webContents.send).toHaveBeenCalledExactlyOnceWith(
    'settings-window-hidden',
  )
})

describe('createSettingsWindow — blur-during-resize guard', () => {
  test('skips hiding the window when blur fires during a manual resize drag', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act: simulate the user beginning a resize drag (will-resize fires), then
    // immediately blurring the window (e.g. keyboard focus moves elsewhere).
    fireEvent(captured, 'will-resize')
    fireEvent(captured, 'blur')

    // Assert: the window should NOT hide mid-drag
    expect(captured.win.hide).not.toHaveBeenCalled()
  })

  test('hides on blur after 500 ms when the user clicked the handle without moving', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act: user clicks the resize handle but releases without moving —
    // will-resize fires but resize never does. The 500 ms failsafe must
    // self-clear the guard so a later blur can still dismiss the window.
    fireEvent(captured, 'will-resize')
    vi.advanceTimersByTime(500) // failsafe fires → isResizing = false

    // blur fires after the user clicks elsewhere
    fireEvent(captured, 'blur')

    // Assert: window hides now that the guard has cleared
    expect(captured.win.hide).toHaveBeenCalledTimes(1)
  })

  test('hides the window on blur once the resize debounce has settled', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act: simulate resize drag, fire the last resize event, wait for debounce
    fireEvent(captured, 'will-resize')
    fireEvent(captured, 'resize')
    vi.advanceTimersByTime(200) // debounce settles → isResizing = false

    // Now blur fires (user clicks away after finishing resize)
    fireEvent(captured, 'blur')

    // Assert: window hides normally once resizing is done
    expect(captured.win.hide).toHaveBeenCalledTimes(1)
  })
})

describe('createSettingsWindow — closed event cleanup', () => {
  test('cancels pending persist when the window is closed mid-resize', () => {
    // Arrange
    const { configManager, update } = createConfigStub()
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act: start a resize (will-resize), fire resize, then close before debounce fires
    fireEvent(captured, 'will-resize')
    fireEvent(captured, 'resize')
    // Simulate window close — closed handler clears the timer
    fireEvent(captured, 'closed')
    // Advance past the debounce — timer was cancelled so update should NOT fire
    vi.advanceTimersByTime(300)

    // Assert
    expect(update).not.toHaveBeenCalled()
  })

  test('closes on blur normally after the window is reopened', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // First window: start resizing, then close
    windowManager.createSettingsWindow()
    const firstCapture = capturedWindows[0]
    if (!firstCapture) throw new Error('Expected first settings window')
    fireEvent(firstCapture, 'will-resize')
    fireEvent(firstCapture, 'closed')

    // Re-create (reopen after close)
    capturedWindows.length = 0 // reset capture array
    windowManager.createSettingsWindow()
    const secondCapture = capturedWindows[0]
    if (!secondCapture) throw new Error('Expected second settings window')

    // Act: blur on the new window — isResizing should be false after the close reset
    fireEvent(secondCapture, 'blur')

    // Assert: second window hides normally
    expect(secondCapture.win.hide).toHaveBeenCalledTimes(1)
  })
})

// Value: protects=reading the steps for Chrome while doing them there; fails_when=Settings hides at the first click in another app, or never again; no_claim=what macOS does with the windows.
test('Settings stays while the writer follows steps in another app, and hides again after they came back', () => {
  // Arrange
  const windowManager = new WindowManager(SERVER_URL)
  windowManager.createSettingsWindow()
  const captured = capturedWindows[0]
  if (!captured) throw new Error('Expected a settings window to be created')

  // Act
  windowManager.keepSettingsOpen()
  fireEvent(captured, 'blur')

  // Assert
  expect(captured.win.hide).not.toHaveBeenCalled()

  // Act
  fireEvent(captured, 'focus')
  fireEvent(captured, 'blur')

  // Assert
  expect(captured.win.hide).toHaveBeenCalledTimes(1)
})

describe('resetSettingsPopoverSize', () => {
  test('writes default dimensions to config', () => {
    // Arrange
    const { configManager, update } = createConfigStub({
      'settingsPopover.width': 700,
      'settingsPopover.height': 800,
    })
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()

    // Act
    windowManager.resetSettingsPopoverSize()

    // Assert — config is reset to 740×680
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        'settingsPopover.width': 740,
        'settingsPopover.height': 680,
      }),
    )
  })

  test('repositions and resizes the window to 740×680 at the tray position', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Act
    windowManager.resetSettingsPopoverSize()

    // Assert — setBounds called with default 740×680 (x/y may vary by tray position)
    expect(captured.win.setBounds).toHaveBeenCalledWith(
      expect.objectContaining({ width: 740, height: 680 }),
    )
  })

  test('still resets config but skips setBounds when the window is destroyed', () => {
    // Arrange
    const { configManager, update } = createConfigStub()
    const windowManager = new WindowManager(SERVER_URL, configManager)
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Make the window appear destroyed
    captured.win.isDestroyed.mockReturnValue(true)

    // Act
    windowManager.resetSettingsPopoverSize()

    // Assert — config still resets but setBounds is NOT called on a dead window
    expect(update).toHaveBeenCalled()
    expect(captured.win.setBounds).not.toHaveBeenCalled()
  })

  test('does not throw when called before any settings window is created', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act + Assert — should not throw
    expect(() => windowManager.resetSettingsPopoverSize()).not.toThrow()
  })
})

describe('createSettingsWindow — bundled document (#216 D5)', () => {
  test('loads the bundled settings document, never the remote site', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.win.loadURL).toHaveBeenCalledExactlyOnceWith(
      'corelive-editor://app/settings.html',
    )
  })

  test('runs sandboxed with context isolation and its own preload, so no remote capability leaks in', () => {
    // Arrange
    const windowManager = new WindowManager(SERVER_URL)

    // Act
    windowManager.createSettingsWindow()
    const captured = capturedWindows[0]
    if (!captured) throw new Error('Expected a settings window to be created')

    // Assert
    expect(captured.options.webPreferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      preload: expect.stringMatching(/preload-settings\.cjs$/),
    })
  })
})

describe('Settings beside an open LiveEditor', () => {
  /** Opens LiveEditor at a place, with Settings after it. */
  function openBoth(editor: {
    x: number
    y: number
    width: number
    height: number
  }) {
    const windowManager = new WindowManager(SERVER_URL)
    windowManager.createLiveEditorWindow()
    const panel = capturedWindows[0]
    if (!panel) throw new Error('Expected LiveEditor to be created')
    const state = { hasKeyboard: false }
    Object.assign(panel.win, {
      isVisible: vi.fn(() => true),
      isFocused: vi.fn(() => state.hasKeyboard),
      getBounds: vi.fn(() => editor),
    })
    windowManager.createSettingsWindow()
    const settings = capturedWindows[1]
    if (!settings) throw new Error('Expected Settings to be created')
    Object.assign(settings.win, {
      isVisible: vi.fn(() => true),
      isFocused: vi.fn(() => false),
    })
    return { windowManager, settings, state }
  }

  // Value: protects=seeing what a setting does; fails_when=a click on LiveEditor puts Settings away; no_claim=how long macOS takes
  // to move the keyboard, which the QA in the real app looks at.
  test('stays when LiveEditor gets the keyboard, and goes when another app does', () => {
    // Arrange
    const { windowManager, settings, state } = openBoth({
      x: 100,
      y: 100,
      width: 480,
      height: 640,
    })
    const listeners = new Map<string, () => void>()
    windowManager.followAppSwitches({
      on: ((event: string, listener: () => void) =>
        listeners.set(event, listener)) as never,
    })

    // Act
    fireEvent(settings, 'blur')
    state.hasKeyboard = true
    vi.advanceTimersByTime(200)

    // Assert
    expect(settings.win.hide).not.toHaveBeenCalled()

    // Act
    state.hasKeyboard = false
    listeners.get('did-resign-active')?.()

    // Assert
    expect(settings.win.hide).toHaveBeenCalledTimes(1)
  })

  // Value: protects=steps in another app that Settings explains; fails_when=a click outside a moment before takes the window away after all; no_claim=which steps those are.
  test('stays when a step in another app began a moment after it lost the keyboard', () => {
    // Arrange
    const { windowManager, settings } = openBoth({
      x: 100,
      y: 100,
      width: 480,
      height: 640,
    })

    // Act
    fireEvent(settings, 'blur')
    windowManager.keepSettingsOpen()
    vi.advanceTimersByTime(200)

    // Assert
    expect(settings.win.hide).not.toHaveBeenCalled()
  })

  test('goes when the keyboard leaves for another app and not for LiveEditor', () => {
    // Arrange
    const { settings } = openBoth({ x: 100, y: 100, width: 480, height: 640 })

    // Act
    fireEvent(settings, 'blur')
    vi.advanceTimersByTime(200)

    // Assert
    expect(settings.win.hide).toHaveBeenCalledTimes(1)
  })

  test.each([
    {
      where: 'right of LiveEditor',
      editor: { x: 100, y: 120, width: 480, height: 640 },
      place: { x: 592, y: 120 },
    },
    {
      where: 'left of it at the right edge of the screen',
      editor: { x: 1400, y: 120, width: 480, height: 640 },
      place: { x: 648, y: 120 },
    },
    {
      where: 'higher when it would end below the screen',
      editor: { x: 100, y: 900, width: 480, height: 180 },
      place: { x: 592, y: 400 },
    },
    {
      where: 'in the middle of the screen when neither side has room',
      editor: { x: 500, y: 0, width: 1000, height: 1080 },
      place: { x: 590, y: 200 },
    },
  ])('opens $where', ({ editor, place }) => {
    // Arrange / Act
    const { settings } = openBoth(editor)

    // Assert
    expect(settings.options).toMatchObject({ ...place, movable: true })
  })

  // Value: protects=the login page that somebody asked for in LiveEditor; fails_when=Settings, which stands above all windows, covers it; no_claim=where macOS puts the login window.
  test('goes away when the login window opens', () => {
    // Arrange
    const { windowManager, settings } = openBoth({
      x: 100,
      y: 100,
      width: 480,
      height: 640,
    })

    // Act
    windowManager.showLoginWindow()

    // Assert
    expect(settings.win.hide).toHaveBeenCalled()
  })

  // Value: protects=Settings where somebody moved it; fails_when=Command+Comma in LiveEditor puts it back beside the window; no_claim=the move itself.
  test('stays where it was moved when it is asked for again', () => {
    // Arrange
    const { windowManager, settings } = openBoth({
      x: 100,
      y: 100,
      width: 480,
      height: 640,
    })
    const setPosition = vi.fn()
    const setBounds = vi.fn()
    Object.assign(settings.win, { setPosition, setBounds })

    // Act
    windowManager.openSettings()

    // Assert
    expect(setPosition).not.toHaveBeenCalled()
    expect(setBounds).not.toHaveBeenCalled()
  })

  // Value: protects=the open section and unsaved Daily lines; fails_when=the red button or Command+W ends the window, or quitting is blocked by it; no_claim=the button itself, which macOS draws.
  test('a close puts it away, and quitting CoreLive ends it', () => {
    // Arrange
    const { windowManager, settings } = openBoth({
      x: 100,
      y: 100,
      width: 480,
      height: 640,
    })
    const close = { preventDefault: vi.fn() }

    // Act
    fireEvent(settings, 'close', close)

    // Assert
    expect(close.preventDefault).toHaveBeenCalledOnce()
    expect(settings.win.hide).toHaveBeenCalledOnce()

    // Act
    windowManager.allowWindowCloseForQuit()
    const quit = { preventDefault: vi.fn() }
    fireEvent(settings, 'close', quit)

    // Assert
    expect(quit.preventDefault).not.toHaveBeenCalled()
  })
})
