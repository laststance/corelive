/**
 * @fileoverview What an AI agent opens stays behind, and the person who writes keeps the keyboard.
 *
 * Value: protects=somebody writes, and no letter goes into a window that an agent opened; fails_when=such a window takes
 * the focus, stands in front, floats, asks in a dialog, closes the sign-in, or a way of the person no longer comes to
 * the front; no_claim=that macOS orders the windows like the stand-in below, which the check with real keys in a
 * virtual machine covers (Issue #405).
 */
import { EventEmitter } from 'node:events'

import { beforeEach, expect, test, vi } from 'vitest'

import type { ConfigManager } from '../ConfigManager'
import { WindowManager } from '../WindowManager'

/** One window of CoreLive on the Mac of a test. */
interface MacWindow {
  page: string
  isVisible: () => boolean
  isFocused: () => boolean
  floats: boolean
  show: () => void
  hide: () => void
  focus: () => void
  finishLoading: () => void
  failLoading: () => void
  close: () => void
  emit: (event: string, ...args: unknown[]) => void
}

const { mac, dialogs } = vi.hoisted(() => ({
  /** `order` lists what is on the screen from front to back. */
  mac: {
    windows: [] as MacWindow[],
    order: [] as MacWindow[],
    withKeyboard: null as MacWindow | null,
    isCoreLiveInFront: false,
    isCoreLiveHidden: false,
  },
  dialogs: vi.fn(async () => ({ response: 1 })),
}))

// Plays the part of macOS, with what Electron 45 did in the virtual machine: `moveTop()` shows a hidden window. It
// stands behind another app that is in front, but on top while CoreLive is in front. Showing one window of a hidden
// app brings back the others.
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class BrowserWindow extends EventEmitter {
    page = ''
    floats: boolean
    isGone = false
    webContents = Object.assign(new EventEmitter(), {
      getURL: () => this.page,
      isDestroyed: () => this.isGone,
      send: vi.fn(),
    })
    constructor(options: { alwaysOnTop?: boolean }) {
      super()
      this.floats = options.alwaysOnTop ?? false
      mac.windows.push(this)
    }
    static getFocusedWindow = () => mac.withKeyboard
    loadURL = async (url: string): Promise<void> => {
      this.page = url
    }
    isDestroyed = () => this.isGone
    isVisible = () => !mac.isCoreLiveHidden && mac.order.includes(this)
    isFocused = () => mac.withKeyboard === this
    getBounds = () => ({ x: 0, y: 0, width: 740, height: 560 })
    setPosition = () => undefined
    setOpacity = () => undefined
    setMaximizable = () => undefined
    setVisibleOnAllWorkspaces = () => undefined
    setAlwaysOnTop = (floats: boolean): void => {
      this.floats = floats
    }
    moveTop = (): void => {
      mac.isCoreLiveHidden = false
      mac.order = [this, ...mac.order.filter((other) => other !== this)]
    }
    show = (): void => {
      mac.isCoreLiveInFront = true
      this.moveTop()
      this.takeKeyboard()
    }
    focus = (): void => {
      if (this.isVisible()) this.show()
    }
    takeKeyboard(): void {
      const before = mac.withKeyboard
      if (before === this) return
      mac.withKeyboard = this
      before?.emit('blur')
      this.emit('focus')
    }
    hide = (): void => {
      mac.order = mac.order.filter((other) => other !== this)
      if (mac.withKeyboard === this) mac.withKeyboard = null
      this.emit('hide')
    }
    close = (): void => {
      this.isGone = true
      this.hide()
      this.emit('closed')
    }
    finishLoading = (): void => {
      this.webContents.emit('did-finish-load')
      this.emit('ready-to-show')
    }
    failLoading = (): void => {
      this.webContents.emit('did-fail-load', {}, -6, 'gone', this.page, true)
    }
  }
  return {
    app: {
      isActive: () => mac.isCoreLiveInFront,
      isHidden: () => mac.isCoreLiveHidden,
    },
    BrowserWindow,
    dialog: { showMessageBox: dialogs },
    nativeTheme: { shouldUseDarkColors: false },
    screen: {
      getPrimaryDisplay: () => ({
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
      }),
      getDisplayMatching: () => ({
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
      }),
    },
    shell: {},
  }
})
vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/** Starts CoreLive with the settings that the person has saved. */
function startCoreLive(saved: Record<string, unknown> = {}): WindowManager {
  const config = {
    get: (key: string, fallback?: unknown) => saved[key] ?? fallback,
    set: () => true,
    getSection: () => ({}),
  } as unknown as ConfigManager
  return new WindowManager('https://corelive.app', config, null)
}

/** The newest window with this page. */
function find(page: string): MacWindow {
  const found = mac.windows
    .filter((window) => window.page.endsWith(page))
    .at(-1)
  if (!found) throw new Error(`CoreLive has no window with ${page}.`)
  return found
}

/** The person opens LiveEditor and writes in it. */
function writeInLiveEditor(windows: WindowManager): MacWindow {
  windows.showLiveEditor()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()
  return liveEditor
}

/** The person clicks a window of another app. */
function clickOtherApp(): void {
  mac.isCoreLiveInFront = false
  mac.withKeyboard?.emit('blur')
  mac.withKeyboard = null
}

beforeEach(() => {
  mac.windows = []
  mac.order = []
  mac.withKeyboard = null
  mac.isCoreLiveInFront = false
  mac.isCoreLiveHidden = false
  dialogs.mockClear()
})

test('somebody who writes in LiveEditor keeps the keyboard when an agent opens Settings', () => {
  // Arrange
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)

  // Act
  const answer = windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(mac.order).toEqual([liveEditor, settings])
  expect(liveEditor.isFocused()).toBe(true)
  // A floating window would stand above LiveEditor and every other app.
  expect(settings.floats).toBe(false)
})

test('somebody who writes in another app keeps the keyboard when an agent opens LiveEditor with "Keep on top"', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })

  // Act
  const answer = windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(liveEditor.isVisible()).toBe(true)
  expect(mac.isCoreLiveInFront).toBe(false)
  expect(liveEditor.floats).toBe(false)
})

test('a window that an agent opened floats again once the person clicks it', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  liveEditor.focus()
  settings.focus()

  // Assert
  expect(liveEditor.floats).toBe(true)
  expect(settings.floats).toBe(true)
})

test('LiveEditor without "Keep on top" does not float after the person clicks it', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Act
  liveEditor.focus()

  // Assert
  expect(liveEditor.floats).toBe(false)
})

test('an open LiveEditor and an open Settings stay as they are when an agent asks for them', () => {
  // Arrange
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  // It leads the editor back to its note, away from Your Year.
  const noteIsOpened = vi.fn()
  windows.setOnEditorShown(noteIsOpened)

  // Act
  const answers = [windows.openLiveEditorBehind(), windows.openSettingsBehind()]

  // Assert
  expect(answers).toEqual(['already-open', 'already-open'])
  expect(mac.order).toEqual([settings, liveEditor])
  expect(settings.isFocused()).toBe(true)
  expect(settings.floats).toBe(true)
  expect(noteIsOpened).not.toHaveBeenCalled()
})

test('the shortcut brings LiveEditor to the front while it still loads for an agent', () => {
  // Arrange
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  windows.openLiveEditorBehind()
  const playSound = vi.fn()

  // Act
  const isOpening = windows.toggleLiveEditor(playSound)
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(isOpening).toBe(true)
  expect(liveEditor.isFocused()).toBe(true)
  expect(liveEditor.floats).toBe(true)
  expect(playSound).toHaveBeenCalledOnce()
})

test('an agent cannot send LiveEditor behind while it loads for the person', () => {
  // Arrange
  const windows = startCoreLive()
  windows.showLiveEditor()
  const liveEditor = find('index.html')

  // Act
  const answer = windows.openLiveEditorBehind()
  liveEditor.finishLoading()

  // Assert
  expect(answer).toBe('opening')
  expect(liveEditor.isFocused()).toBe(true)
})

test('the menu brings Settings to the front while it still loads for an agent', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettingsBehind()
  const settings = find('settings.html')

  // Act
  windows.openSettings()
  settings.finishLoading()

  // Assert
  expect(settings.isFocused()).toBe(true)
  expect(settings.floats).toBe(true)
})

test('Settings that an agent opened once more stays behind, with the page it had', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()
  settings.hide()
  const liveEditor = writeInLiveEditor(windows)

  // Act
  const answer = windows.openSettingsBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(mac.windows).toHaveLength(2)
  expect(mac.order).toEqual([liveEditor, settings])
  expect(liveEditor.isFocused()).toBe(true)
  expect(settings.floats).toBe(false)
})

test('Settings that an agent opened is still there when the person leaves CoreLive, and goes away after a visit', () => {
  // Arrange
  const windows = startCoreLive()
  const app = new EventEmitter()
  windows.followAppSwitches(app as unknown as Electron.App)
  writeInLiveEditor(windows)
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()
  const leave = (): void => {
    clickOtherApp()
    app.emit('did-resign-active')
  }

  // Act
  leave()
  const waits = settings.isVisible()
  settings.show()
  leave()

  // Assert
  expect(waits).toBe(true)
  expect(settings.isVisible()).toBe(false)
})

test('a question that waits in LiveEditor is not covered by Settings of an agent', () => {
  // Arrange: a dialog in LiveEditor has the keyboard, so no window of CoreLive has the focus
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  liveEditor.emit('sheet-begin')
  mac.withKeyboard = null

  // Act
  windows.openSettingsBehind()
  const settings = find('settings.html')
  settings.finishLoading()

  // Assert
  expect(mac.order).toEqual([liveEditor, settings])
})

test('LiveEditor with "Keep on top" does not cover the front app when an agent opens Settings of a hidden CoreLive', () => {
  // Arrange: the person wrote in LiveEditor, and then chose Hide CoreLive
  const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
  const liveEditor = writeInLiveEditor(windows)
  clickOtherApp()
  mac.isCoreLiveHidden = true

  // Act
  windows.openSettingsBehind()
  find('settings.html').finishLoading()

  // Assert
  expect(liveEditor.isVisible()).toBe(true)
  expect(liveEditor.floats).toBe(false)
  liveEditor.focus()
  expect(liveEditor.floats).toBe(true)
})

test('somebody who signs in keeps the sign-in window when an agent opens LiveEditor', () => {
  // Arrange
  const windows = startCoreLive()
  windows.showLoginWindow()
  const signIn = find('/login-shell')

  // Act
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(mac.order).toEqual([signIn, liveEditor])
  expect(signIn.isFocused()).toBe(true)
})

test('somebody who types in Settings keeps it when an agent opens the sign-in window', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openSettings()
  const settings = find('settings.html')
  settings.finishLoading()

  // Act
  const answer = windows.openLoginWindowBehind()

  // Assert
  expect(answer).toBe('opened')
  expect(mac.order).toEqual([settings, find('/login-shell')])
  expect(settings.isFocused()).toBe(true)
})

test('a sign-in window of an agent that finds a session leaves the keyboard to the person', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')

  // Act
  windows.completeLogin(senderOf(signIn))
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(mac.order).toEqual([liveEditor])
  expect(mac.isCoreLiveInFront).toBe(false)
})

test('the next sign-in works after one that found LiveEditor already open behind', () => {
  // Arrange
  const windows = startCoreLive()
  writeInLiveEditor(windows)
  clickOtherApp()
  windows.openLoginWindowBehind()
  windows.completeLogin(senderOf(find('/login-shell')))
  expect(mac.isCoreLiveInFront).toBe(false)

  // Act
  windows.showLoginWindow()
  const signIn = find('/login-shell')
  windows.completeLogin(senderOf(signIn))

  // Assert
  expect(signIn.isVisible()).toBe(false)
  expect(find('index.html').isFocused()).toBe(true)
})

test('somebody who signed in themselves in the window of an agent sees LiveEditor in front', () => {
  // Arrange
  const windows = startCoreLive()
  windows.openLoginWindowBehind()
  const signIn = find('/login-shell')
  signIn.focus()

  // Act
  windows.completeLogin(senderOf(signIn))
  const liveEditor = find('index.html')
  liveEditor.finishLoading()

  // Assert
  expect(liveEditor.isFocused()).toBe(true)
})

test('somebody types on after an agent wanted to quit and the writing could not be saved', () => {
  // Arrange: typing stops for the save, until LiveEditor hears that it is shown
  const windows = startCoreLive()
  const liveEditor = writeInLiveEditor(windows)
  const typingGoesOn = vi.fn()
  windows.setOnEditorShown(typingGoesOn)

  // Act
  windows.showUnsavedWritingBehind()

  // Assert
  expect(typingGoesOn).toHaveBeenCalledOnce()
  expect(liveEditor.isFocused()).toBe(true)
})

test('a window of an agent that cannot load asks nothing, and the person can still open it', async () => {
  // Arrange
  vi.useFakeTimers()
  const windows = startCoreLive()
  windows.openLiveEditorBehind()
  const liveEditor = find('index.html')

  // Act: the first load and its three repetitions fail
  for (let load = 0; load < 4; load++) {
    liveEditor.failLoading()
    await vi.advanceTimersByTimeAsync(3_000)
  }
  vi.useRealTimers()

  // Assert
  expect(dialogs).not.toHaveBeenCalled()
  expect(liveEditor.isVisible()).toBe(false)
  windows.showLiveEditor()
  liveEditor.finishLoading()
  expect(liveEditor.isFocused()).toBe(true)
})

/** The page of a window, the way a message of it arrives in the main process. */
function senderOf(window: MacWindow): Electron.WebContents {
  return (window as unknown as Electron.BrowserWindow).webContents
}
