/**
 * Plays the part of macOS and Electron for the tests that ask which window stands where, and who has the keyboard.
 *
 * It does what Electron 45 did in a virtual machine with macOS 26.5:
 * - `moveTop()` shows a hidden window. It stands behind another app that is in front, but on top while CoreLive is in
 *   front. Showing one window of a hidden app brings back the others.
 * - A window that changes its level comes to the front of that level.
 * - Who leaves CoreLive takes the keyboard away first. Then `did-resign-active` comes, and the `blur` after it.
 * - Who shows a window from another app gets `did-become-active` a moment later, and then the `focus`.
 * - Who comes back with a click has no keyboard yet when `did-become-active` comes. With Command+Tab it is there.
 *
 * @example vi.mock('electron', async () => (await import('../macTestkit')).electronOfMac)
 */
import { EventEmitter } from 'node:events'

import { vi } from 'vitest'

/** The level of a window with `alwaysOnTop`, in macOS. */
const FLOATING_LEVEL = 3

/** What is on the screen of the Mac of a test. */
export const mac = {
  windows: [] as StandInWindow[],
  /** The open windows, the one that was last in front first, whatever their level. */
  stack: [] as StandInWindow[],
  withKeyboard: null as StandInWindow | null,
  isCoreLiveInFront: false,
  isCoreLiveHidden: false,
  /** The open windows of CoreLive as a person sees them, from front to back. */
  get order(): StandInWindow[] {
    return [...this.stack].sort((a, b) => b.level - a.level)
  },
}

/** The answer of every dialog is its second button. */
export const dialogs = vi.fn(async () => ({ response: 1 }))

/** One window of CoreLive. */
export class StandInWindow extends EventEmitter {
  page = ''
  level: number
  isGone = false
  webContents = Object.assign(new EventEmitter(), {
    getURL: () => this.page,
    isDestroyed: () => this.isGone,
    send: vi.fn(),
  })
  constructor(options: { alwaysOnTop?: boolean }) {
    super()
    this.level = options.alwaysOnTop ? FLOATING_LEVEL : 0
    mac.windows.push(this)
    // Only WindowManager calls these, so no test asks for them by name.
    Object.assign(this, {
      loadURL: async (url: string): Promise<void> => {
        this.page = url
      },
      isDestroyed: () => this.isGone,
      getBounds: () => ({ x: 0, y: 0, width: 740, height: 560 }),
      setPosition: () => undefined,
      setOpacity: () => undefined,
      setMaximizable: () => undefined,
      setVisibleOnAllWorkspaces: () => undefined,
      showInactive: () => this.moveTop(),
      setAlwaysOnTop: (floats: boolean, _level?: string, relativeLevel = 0) => {
        const level = floats ? FLOATING_LEVEL + relativeLevel : 0
        if (level === this.level) return
        this.level = level
        if (mac.stack.includes(this)) this.moveTop()
      },
    })
  }
  static getFocusedWindow = () => mac.withKeyboard
  /** Whether it stands above the windows of other apps. */
  get floats(): boolean {
    return this.level > 0
  }
  isVisible = () => !mac.isCoreLiveHidden && mac.stack.includes(this)
  isFocused = () => mac.withKeyboard === this
  moveTop = (): void => {
    mac.isCoreLiveHidden = false
    mac.stack = [this, ...mac.stack.filter((other) => other !== this)]
  }
  show = (): void => {
    this.moveTop()
    const before = mac.withKeyboard
    mac.withKeyboard = this
    const sayFocus = (): void => {
      if (before === this || mac.withKeyboard !== this) return
      before?.emit('blur')
      this.emit('focus')
    }
    if (mac.isCoreLiveInFront) return sayFocus()
    mac.isCoreLiveInFront = true
    // Whoever shows a window goes on before macOS says so.
    queueMicrotask(() => {
      app.emit('did-become-active')
      sayFocus()
    })
  }
  focus = (): void => {
    if (this.isVisible()) this.show()
  }
  hide = (): void => {
    mac.stack = mac.stack.filter((other) => other !== this)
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

const app = Object.assign(new EventEmitter(), {
  isActive: () => mac.isCoreLiveInFront,
  isHidden: () => mac.isCoreLiveHidden,
})

const workArea = { x: 0, y: 0, width: 1920, height: 1080 }

/** What `electron` exports, as far as `WindowManager` uses it. */
export const electronOfMac = {
  app,
  BrowserWindow: StandInWindow,
  dialog: { showMessageBox: dialogs },
  nativeTheme: { shouldUseDarkColors: false },
  screen: {
    getPrimaryDisplay: () => ({ workArea }),
    getDisplayMatching: () => ({ workArea }),
  },
  shell: {},
}

/** Takes every window off the screen. Call it before each test.
 * @example beforeEach(clearMac)
 */
export function clearMac(): void {
  app.removeAllListeners()
  mac.windows = []
  mac.stack = []
  mac.withKeyboard = null
  mac.isCoreLiveInFront = false
  mac.isCoreLiveHidden = false
  dialogs.mockClear()
}

/** The newest window with this page.
 * @example find('settings.html').isVisible() // => true
 */
export function find(page: string): StandInWindow {
  const found = mac.windows
    .filter((window) => window.page.endsWith(page))
    .at(-1)
  if (!found) throw new Error(`CoreLive has no window with ${page}.`)
  return found
}

/** Lets macOS say that CoreLive is active, after CoreLive has shown a window from another app.
 * @example await settle()
 */
export async function settle(): Promise<void> {
  await Promise.resolve()
}

/** Another app comes to the front, by a click or because macOS says so.
 * @example clickOtherApp()
 */
export function clickOtherApp(): void {
  const before = mac.withKeyboard
  mac.isCoreLiveInFront = false
  mac.withKeyboard = null
  app.emit('did-resign-active')
  before?.emit('blur')
}

/** The person clicks a window of CoreLive, from here or from another app.
 * @example click(find('settings.html'))
 */
export function click(window: StandInWindow): void {
  if (!mac.isCoreLiveInFront) {
    mac.isCoreLiveInFront = true
    app.emit('did-become-active')
  }
  window.focus()
}

/** The person comes back with Command+Tab. macOS gives the keyboard to the window in front.
 * @example comeBack()
 */
export function comeBack(): void {
  const next = mac.order[0] ?? null
  mac.isCoreLiveInFront = true
  mac.withKeyboard = next
  app.emit('did-become-active')
  if (mac.withKeyboard === next) next?.emit('focus')
}
