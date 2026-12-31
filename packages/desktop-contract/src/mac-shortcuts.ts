/** What macOS does with some keys in every app, by the keys in alphabetical order. */
const MAC_SHORTCUTS: Readonly<Record<string, string>> = {
  'command+space': 'Spotlight',
  'command+option+space': 'the search in Finder',
  'control+space': 'the keyboard languages',
  'control+option+space': 'the keyboard languages',
  'command+control+space': 'emoji and symbols',
  'command+shift+3': 'screenshots',
  'command+shift+4': 'screenshots',
  'command+shift+5': 'screenshots',
  'command+control+shift+3': 'screenshots',
  'command+control+shift+4': 'screenshots',
  'control+up': 'Mission Control',
  'control+down': 'the windows of an app',
  'control+left': 'the desktop on the left',
  'control+right': 'the desktop on the right',
  'command+tab': 'the list of open apps',
  'command+shift+tab': 'the list of open apps',
  'command+control+q': 'the lock screen',
  'command+option+esc': 'closing an app that hangs',
  'command+option+d': 'hiding the Dock',
}

/** The names that Electron has for one key. */
const ONE_NAME: Readonly<Record<string, string>> = {
  commandorcontrol: 'command',
  cmdorctrl: 'command',
  cmd: 'command',
  meta: 'command',
  super: 'command',
  ctrl: 'control',
  alt: 'option',
  escape: 'esc',
}
const MODIFIERS = ['command', 'control', 'option', 'shift']

/**
 * Finds what macOS uses some keys for, so that CoreLive never takes them away from every other app.
 *
 * Settings refuses them as the shortcut of LiveEditor and says why. The main process leaves them out when it
 * looks for keys that are free. They are the keys of a new Mac; somebody can have changed them.
 * @param accelerator - Keys in the way of Electron.
 * @returns A name for a sentence, or null for keys that macOS leaves alone.
 * @example findMacShortcut('CommandOrControl+Space') // => 'Spotlight'
 */
export function findMacShortcut(accelerator: string): string | null {
  return MAC_SHORTCUTS[toKeys(accelerator).join('+')] ?? null
}

/** Keys that the menus of nearly every Mac app have with Command, and the two of LiveEditor itself. */
const APP_KEYS = new Set('acdfhmnopqrstvwxyz,'.split(''))

/**
 * Tells whether other apps need these keys, such as Command+C. A global shortcut would take them away from all of them.
 *
 * Settings refuses them, and the main process leaves them out when it looks for keys that are free.
 * @param accelerator - Keys in the way of Electron.
 * @example isAppShortcut('CommandOrControl+C') // => true
 */
export function isAppShortcut(accelerator: string): boolean {
  const [held, key, ...others] = toKeys(accelerator)
  return (
    held === 'command' &&
    others.length === 0 &&
    key !== undefined &&
    APP_KEYS.has(key)
  )
}

/** Names the keys of an accelerator in one way, the held ones first.
 * @example toKeys('Shift+CmdOrCtrl+4') // => ['command', 'shift', '4']
 */
function toKeys(accelerator: string): string[] {
  const names = accelerator
    .toLowerCase()
    .split('+')
    .map((name) => ONE_NAME[name] ?? name)
  return [
    ...MODIFIERS.filter((modifier) => names.includes(modifier)),
    ...names.filter((name) => !MODIFIERS.includes(name)),
  ]
}
