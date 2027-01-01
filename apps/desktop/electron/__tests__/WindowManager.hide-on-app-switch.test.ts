/**
 * @fileoverview LiveEditor goes away when another app becomes active, if the writer asked for it.
 *
 * Value: protects=the panel leaves the screen only after a real app switch, never with unsaved
 * writing, and is back on return; fails_when=it hides by default, while opening, while quitting or
 * after a failed save, or a panel that was put away on purpose comes back; no_claim=that macOS
 * sends `did-resign-active` and `did-become-active`, which the VM check covers.
 */
import { EventEmitter } from 'node:events'

import { beforeEach, expect, test, vi } from 'vitest'

import type { ConfigManager } from '../ConfigManager'
import { WindowManager } from '../WindowManager'

const { page, panel } = vi.hoisted(() => ({
  page: { finishLoading: (): void => undefined },
  panel: {
    isVisible: true,
    hide: vi.fn(),
    show: vi.fn(),
    listeners: new Map<string, () => void>(),
  },
}))

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(function () {
    return {
      close: vi.fn(),
      focus: vi.fn(),
      hide: panel.hide,
      show: panel.show,
      once: vi.fn(),
      removeListener: vi.fn(),
      isDestroyed: () => false,
      isVisible: () => panel.isVisible,
      loadURL: async () => undefined,
      on: vi.fn((event: string, listener: () => void) => {
        panel.listeners.set(event, listener)
      }),
      setOpacity: vi.fn(),
      setVisibleOnAllWorkspaces: vi.fn(),
      setMaximizable: vi.fn(),
      webContents: {
        on: vi.fn((event: string, listener: () => void) => {
          if (event === 'did-finish-load') page.finishLoading = listener
        }),
        getURL: () => 'corelive-editor://app/index.html',
        off: vi.fn(),
        removeListener: vi.fn(),
        send: vi.fn(),
        isDestroyed: () => false,
      },
    }
  }),
  screen: {
    getPrimaryDisplay: () => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    }),
  },
}))
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/**
 * Builds a window manager with an open LiveEditor and an in-memory config.
 * @param saved - Config values that are already on disk.
 * @example const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
 */
function openEditor(saved: Record<string, unknown> = {}, canSave = true) {
  const store = { ...saved }
  const configManager = {
    get: (key: string, fallback?: unknown) => store[key] ?? fallback,
    // Like the real one, it changes its memory also when the file cannot be written.
    set: (key: string, value: unknown) => {
      store[key] = value
      return canSave
    },
    getSection: () => ({}),
  } as unknown as ConfigManager
  const windowManager = new WindowManager(
    'https://corelive.app',
    configManager,
    null,
  )
  windowManager.createLiveEditorWindow()
  return { windowManager, store }
}

beforeEach(() => {
  panel.isVisible = true
  panel.hide.mockReset().mockImplementation(() => {
    panel.isVisible = false
  })
  panel.show.mockReset().mockImplementation(() => {
    panel.isVisible = true
  })
})

test('LiveEditor stays on screen after an app switch unless the writer turned hiding on', async () => {
  // Arrange
  const { windowManager } = openEditor()

  // Act
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
})

test('turning the setting on hides LiveEditor at the next app switch, without a restart', async () => {
  // Arrange
  const { windowManager, store } = openEditor()

  // Act
  const change = windowManager.setLiveEditorHideOnAppSwitch(true)
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(change).toEqual({ enabled: true, persisted: true })
  expect(store['liveEditor.hideOnAppSwitch']).toBe(true)
  expect(didHide).toBe(true)
  expect(panel.hide).toHaveBeenCalledOnce()
})

test('LiveEditor saves the draft before it goes away', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  const order: string[] = []
  windowManager.setBeforeEditorHide(async () => {
    order.push('saved')
    return true
  })
  panel.hide.mockImplementationOnce(() => order.push('hidden'))

  // Act
  await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(order).toEqual(['saved', 'hidden'])
})

test('LiveEditor stays on screen when the draft could not be saved', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  windowManager.setBeforeEditorHide(async () => false)

  // Act
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
})

// Value: protects=the answer to an open Save dialog; fails_when=the window is hidden under its dialog, which Electron reports like a pressed Save; no_claim=that macOS sends the sheet events, which the VM check covers.
test('LiveEditor stays while one of its dialogs is open, and hides again once it is closed', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  panel.listeners.get('sheet-begin')!()

  // Act
  const bySwitch = await windowManager.hideLiveEditorOnAppSwitch()
  const byShortcut = await windowManager.hideLiveEditor()
  const isRaised = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect([bySwitch, byShortcut, isRaised]).toEqual([false, false, false])
  expect(panel.hide).not.toHaveBeenCalled()

  // Act
  panel.listeners.get('sheet-end')!()

  // Assert
  expect(await windowManager.hideLiveEditorOnAppSwitch()).toBe(true)
  expect(panel.hide).toHaveBeenCalledOnce()
})

// Value: protects=a Save dialog that opens while the hide still saves the draft, and typing after it; fails_when=the window is hidden under it, or the field stays disabled; no_claim=none beyond protects.
test('a dialog that opens while the draft is saved keeps LiveEditor on screen and typing goes on', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  const allowTyping = vi.fn()
  windowManager.setOnEditorShown(allowTyping)
  windowManager.setBeforeEditorHide(async () => {
    panel.listeners.get('sheet-begin')!()
    return true
  })

  // Act
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
  expect(allowTyping).toHaveBeenCalledOnce()
})

test('an app switch leaves an already hidden LiveEditor alone', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  const save = vi.fn(async () => true)
  windowManager.setBeforeEditorHide(save)
  panel.isVisible = false

  // Act
  await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(save).not.toHaveBeenCalled()
  expect(panel.hide).not.toHaveBeenCalled()
})

test('an app switch does not cancel an opening that is still loading', async () => {
  // Arrange — the page has not finished loading, so the panel is asked for but not shown.
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  windowManager.showLiveEditor()

  // Act
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
})

test('quitting does not hide LiveEditor or show it again', async () => {
  // Arrange
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  windowManager.allowWindowCloseForQuit()

  // Act
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(didRestore).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
})

/** Opens LiveEditor with hiding on and its page loaded, so it can be shown again at once. */
function openLoadedEditor() {
  const { windowManager } = openEditor({ 'liveEditor.hideOnAppSwitch': true })
  windowManager.showLiveEditor()
  page.finishLoading()
  panel.show.mockClear()
  return windowManager
}

test('switching to another app hides LiveEditor, and switching back shows it', async () => {
  // Arrange — the events macOS sends for a click into another app or Command+Tab.
  const windowManager = openLoadedEditor()
  const app = new EventEmitter()
  windowManager.followAppSwitches(app as unknown as Electron.App)

  // Act / Assert
  app.emit('did-resign-active')
  await vi.waitFor(() => expect(panel.isVisible).toBe(false))
  app.emit('did-become-active')
  expect(panel.isVisible).toBe(true)
})

test('the Settings switch gets an error when the setting could not be written', () => {
  // Arrange
  const { windowManager } = openEditor()
  const unwritable = new WindowManager(
    'https://corelive.app',
    { get: () => false, set: () => false } as unknown as ConfigManager,
    null,
  )

  // Act / Assert
  expect(windowManager.saveLiveEditorHideOnAppSwitch(true)).toBe(true)
  expect(() => unwritable.saveLiveEditorHideOnAppSwitch(true)).toThrow(
    'Could not save the setting',
  )
})

test('coming back to CoreLive shows the LiveEditor that the app switch hid', async () => {
  // Arrange
  const windowManager = openLoadedEditor()
  await windowManager.hideLiveEditorOnAppSwitch()
  expect(panel.isVisible).toBe(false)

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didRestore).toBe(true)
  expect(panel.show).toHaveBeenCalledOnce()
  expect(panel.isVisible).toBe(true)
})

test('opening LiveEditor with the shortcut after a switch shows it once', async () => {
  // Arrange — the shortcut shows it first; the app becomes active right after.
  const windowManager = openLoadedEditor()
  await windowManager.hideLiveEditorOnAppSwitch()
  windowManager.toggleLiveEditor()

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didRestore).toBe(false)
  expect(panel.show).toHaveBeenCalledOnce()
})

test('coming back leaves a LiveEditor that the writer closed out of sight', async () => {
  // Arrange — hidden by a switch, shown again, then closed on purpose.
  const windowManager = openLoadedEditor()
  await windowManager.hideLiveEditorOnAppSwitch()
  windowManager.restoreLiveEditorAfterAppSwitch()
  await windowManager.closeLiveEditor()
  panel.show.mockClear()

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didRestore).toBe(false)
  expect(panel.show).not.toHaveBeenCalled()
})

test('coming back leaves a LiveEditor that an agent hid in the meantime out of sight', async () => {
  // Arrange — the agent asks for the same panel to be hidden while another app is active.
  const windowManager = openLoadedEditor()
  await windowManager.hideLiveEditorOnAppSwitch()
  await windowManager.hideLiveEditor()

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didRestore).toBe(false)
  expect(panel.isVisible).toBe(false)
})

test('coming back while the draft is still being saved keeps LiveEditor on screen', async () => {
  // Arrange
  const windowManager = openLoadedEditor()
  let finishSaving: (didSave: boolean) => void = () => undefined
  windowManager.setBeforeEditorHide(
    async () =>
      new Promise((resolve) => {
        finishSaving = resolve
      }),
  )
  const hiding = windowManager.hideLiveEditorOnAppSwitch()

  // Act
  windowManager.restoreLiveEditorAfterAppSwitch()
  finishSaving(true)

  // Assert
  expect(await hiding).toBe(false)
  expect(panel.hide).not.toHaveBeenCalled()
  expect(panel.isVisible).toBe(true)
})

test('switching apps while a closed LiveEditor is still saving does not bring it back later', async () => {
  // Arrange — the writer closes it, then switches before the draft is saved.
  const windowManager = openLoadedEditor()
  let finishSaving: (didSave: boolean) => void = () => undefined
  windowManager.setBeforeEditorHide(
    async () =>
      new Promise((resolve) => {
        finishSaving = resolve
      }),
  )
  const closing = windowManager.closeLiveEditor()
  const didHide = await windowManager.hideLiveEditorOnAppSwitch()
  finishSaving(true)
  await closing

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didHide).toBe(false)
  expect(didRestore).toBe(false)
  expect(panel.isVisible).toBe(false)
})

test('opening Settings from the menu bar does not bring LiveEditor back over it', async () => {
  // Arrange
  const windowManager = openLoadedEditor()
  await windowManager.hideLiveEditorOnAppSwitch()
  windowManager.openSettings()
  panel.isVisible = true

  // Act
  const didRestore = windowManager.restoreLiveEditorAfterAppSwitch()

  // Assert
  expect(didRestore).toBe(false)
})

// Value: protects=a switch in Settings that went back; fails_when=LiveEditor follows the value that could not be saved; no_claim=none beyond protects.
test('a choice that could not be saved does not count at the next app switch', async () => {
  // Arrange
  const { windowManager } = openEditor(
    { 'liveEditor.hideOnAppSwitch': true },
    false,
  )

  // Act
  const change = windowManager.setLiveEditorHideOnAppSwitch(false)

  // Assert
  expect(change).toEqual({ enabled: false, persisted: false })
  expect(windowManager.getLiveEditorHideOnAppSwitch()).toBe(true)
})
