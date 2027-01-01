/**
 * Keeps CoreLive inside its own process while a test drives it.
 *
 * {@link makeHiddenCopy} puts this file before the built app in a copy of `CoreLive.app`. It replaces
 * only what leaves the app: the screen, the Dock, the menu bar, sounds, login items, global shortcuts,
 * the dialogs of macOS and the browser. Then it starts the unchanged `app.asar`. It is no part of the
 * app that people get.
 *
 * @module hidden
 */
const childProcess = require('node:child_process')
const { EventEmitter } = require('node:events')
const Module = require('node:module')
const { join } = require('node:path')

const electron = require('electron')

const {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Menu,
  net,
  session,
  shell,
  systemPreferences,
} = electron

/** The side of the app that the person at the Mac has: the menu bar and the dialogs. */
const outside = {
  /** The connection of this Mac: `on` or `off`. */
  connection: process.env.E2E_CONNECTION ?? 'off',
  /** The connection goes off as soon as the server gets these words. */
  breaksAfter: null,
  /** Dialogs that wait for an answer, the oldest first. */
  dialogs: [],
  /** Whether the Dock would show the app. */
  hasDockIcon: true,
  /** The icons that the menu bar would show. */
  menuBarIcons: new Set(),
  /** The keys that open CoreLive from every app. */
  shortcuts: new Set(),
  /** Keys that another app has, so macOS does not give them to CoreLive. */
  takenKeys: new Set(),
  /** Lists the items of the menu bar that can be chosen now, each with the key beside it, such as `⇧⌘S`. */
  listMenu: () =>
    Menu.getApplicationMenu()
      .items.filter(canBeChosen)
      .flatMap(({ label: menu, submenu }) =>
        submenu.items.filter(canBeChosen).map((item) => ({
          menu,
          label: item.label,
          shortcut: (item.accelerator ?? '')
            .split('+')
            .map((part) => KEY_SIGNS[part] ?? part)
            .join(''),
          item,
        })),
      ),
  /** Chooses an item, because a hidden app has no menu bar that a pointer or a key could reach. */
  choose: ({ role, click }) => {
    const window = front()
    // macOS sends these two to the field that has the caret.
    if (role === 'undo' || role === 'redo') window.webContents[role]()
    else click(undefined, window, window?.webContents)
  },
}
globalThis.outside = outside
const canBeChosen = ({ enabled, visible }) => enabled && visible
const KEY_SIGNS = { CmdOrCtrl: '⌘', Command: '⌘', Shift: '⇧', Alt: '⌥' }

// The Dock and the front app
app.setActivationPolicy('prohibited')
app.setActivationPolicy = (policy) => {
  outside.hasDockIcon = policy === 'regular'
}
app.dock.show = async () => {}
app.dock.bounce = () => -1
app.focus = () => {}
app.isActive = () => front() !== null

// Settings of the Mac
const loginItem = { openAtLogin: false }
app.setLoginItemSettings = (settings) => void Object.assign(loginItem, settings)
app.getLoginItemSettings = () => ({ ...loginItem })
app.setAsDefaultProtocolClient = () => true
systemPreferences.isTrustedAccessibilityClient = () => false
const { shortcuts, takenKeys } = outside
globalShortcut.register = (key) =>
  !takenKeys.has(key) && Boolean(shortcuts.add(key))
globalShortcut.isRegistered = (key) => shortcuts.has(key)
globalShortcut.unregister = (key) => void shortcuts.delete(key)
globalShortcut.unregisterAll = () => shortcuts.clear()

// Sounds: `--mute-audio` silences the windows, and a program of macOS plays the sound of the shortcut.
shell.beep = () => {}
const { spawn } = childProcess
childProcess.spawn = (program, ...rest) =>
  spawn(program === '/usr/bin/afplay' ? '/usr/bin/true' : program, ...rest)

// Other apps
shell.openExternal = async () => {}
shell.openPath = async () => ''
shell.showItemInFolder = () => {}

// Windows: the app believes that they are on the screen, and the last one has the focus.
const window = BrowserWindow.prototype
const { isVisible } = window
const shown = new Set()
const front = () => [...shown].at(-1) ?? null
/** Puts a window on top and tells both windows about the focus, as macOS does. */
const bringToFront = (next) => {
  const before = front()
  if (before === next) return
  const isNew = !shown.delete(next)
  shown.add(next)
  if (isNew) next.emit('show')
  before?.emit('blur')
  next.emit('focus')
}
window.show = function () {
  bringToFront(this)
}
window.showInactive = function () {
  if (shown.has(this)) return
  const top = front()
  shown.add(this)
  // The window that has the focus keeps it.
  if (top) {
    shown.delete(top)
    shown.add(top)
  }
  this.emit('show')
}
window.focus = function () {
  if (shown.has(this)) bringToFront(this)
}
window.hide = function () {
  const hadFocus = front() === this
  if (!shown.delete(this)) return
  if (hadFocus) {
    this.emit('blur')
    front()?.emit('focus')
  }
  this.emit('hide')
}
// For a hidden window, the same as `showInactive()`. The one that has the focus keeps it.
window.moveTop = window.showInactive
window.isVisible = function () {
  return shown.has(this)
}
window.isFocused = function () {
  return front() === this
}
BrowserWindow.getFocusedWindow = front
app.on('browser-window-created', (_event, created) => {
  // Chromium draws a window that nobody sees only when it may not slow it down.
  created.webContents.setBackgroundThrottling(false)
  created.once('closed', () => shown.delete(created))
  // A click puts its window on top.
  created.webContents.on('input-event', (_input, { type }) => {
    if (type === 'mouseDown') created.focus()
  })
})

// Better no test than a window on the screen of the person at this Mac.
setInterval(() => {
  if (!BrowserWindow.getAllWindows().some((w) => isVisible.call(w))) return
  console.error('macOS shows a window of CoreLive, so it ends.')
  app.exit(1)
}, 50).unref()

// Dialogs of macOS wait until the test answers, as they wait for a person.
const ask =
  (kind) =>
  async (...args) =>
    new Promise((answer) => {
      outside.dialogs.push({ kind, options: args.at(-1), answer })
    })
dialog.showMessageBox = ask('message')
dialog.showOpenDialog = ask('open')
dialog.showSaveDialog = ask('save')
dialog.showErrorBox = (message, detail) =>
  void ask('message')({ message, detail, buttons: ['OK'] })

// The icon in the menu bar, notifications, and the tap that reads the keys of the whole Mac
class Tray extends EventEmitter {
  constructor() {
    super()
    outside.menuBarIcons.add(this)
  }
  setToolTip() {}
  setContextMenu() {}
  setImage() {}
  setTitle() {}
  popUpContextMenu() {}
  setIgnoreDoubleClickEvents() {}
  getBounds() {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  isDestroyed() {
    return !outside.menuBarIcons.has(this)
  }
  destroy() {
    outside.menuBarIcons.delete(this)
  }
}
class Notification extends EventEmitter {
  static isSupported() {
    return false
  }
  show() {}
  close() {}
}
const keyTap = {
  uIOhook: Object.assign(new EventEmitter(), { start() {}, stop() {} }),
  UiohookKey: {},
}
const replaced = new Proxy(electron, {
  get: (real, name) => ({ Tray, Notification })[name] ?? real[name],
})
const load = Module._load
Module._load = function (id, ...rest) {
  if (id === 'electron') return replaced
  if (id === 'uiohook-napi') return keyTap
  return load.call(this, id, ...rest)
}

// The network. With the server of the E2E tests for the website, `corelive.app` is that website, and every other host
// is its made-up internet. Without it, this Mac has no connection.
const { E2E_WEBSITE, E2E_INTERNET } = process.env
const send = globalThis.fetch
const answer = async (request) => {
  if (outside.connection === 'off') throw new TypeError('fetch failed')
  const isBreaking =
    outside.breaksAfter !== null &&
    (await request.clone().text()).includes(outside.breaksAfter)
  if (isBreaking)
    Object.assign(outside, { connection: 'off', breaksAfter: null })
  const { host, pathname, search } = new URL(request.url)
  const address = pathname + search
  // As the real address does
  if (host === 'corelive.app')
    return Response.redirect(`https://www.corelive.app${address}`, 307)
  const server =
    host === 'www.corelive.app' ? E2E_WEBSITE : `${E2E_INTERNET}/${host}`
  const response = await send(
    new Request(server + address, request),
    // Whoever asked follows a redirect, and comes by here again.
    request.redirect === 'follow' ? { redirect: 'manual' } : undefined,
  )
  // The server has the words, and the Mac never hears of it.
  if (isBreaking) throw new TypeError('fetch failed')
  return response
}
// The main process sends the lines, and the windows load the sign-in.
globalThis.fetch = async (input, init) => answer(new Request(input, init))
net.isOnline = () => outside.connection !== 'off'
app
  .whenReady()
  .then(() => session.defaultSession.protocol.handle('https', answer))

// The built app, started the way Electron starts it.
const built = join(process.resourcesPath, 'built', 'app.asar')
const { main, productName, version } = require(join(built, 'package.json'))
app.setName(productName)
app.setVersion(version)
app.setAppPath(built)
require(join(built, main))
