import { globalShortcut } from 'electron'
import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { on: vi.fn(), removeListener: vi.fn() },
  BrowserWindow: { getFocusedWindow: vi.fn(() => null) },
  globalShortcut: {
    isRegistered: vi.fn(() => false),
    register: vi.fn(),
    unregister: vi.fn(),
    unregisterAll: vi.fn(),
  },
}))

import type { NotificationManager } from '../NotificationManager'
import { ShortcutManager } from '../ShortcutManager'
import type { WindowManager } from '../WindowManager'

beforeEach(() => vi.clearAllMocks())

/** Starts with the keys that another app holds already. */
function startWithTakenKeys(taken: string[]) {
  vi.mocked(globalShortcut.register).mockImplementation(
    (accelerator) => !taken.includes(String(accelerator)),
  )
  const showNotification = vi.fn()
  const manager = new ShortcutManager(
    { toggleLiveEditor: vi.fn() } as unknown as WindowManager,
    { showNotification } as unknown as NotificationManager,
    null,
  )
  manager.registerShortcut('Alt+Space', 'toggleLiveEditor', vi.fn())
  return { manager, showNotification }
}

// Value: protects=Spotlight on a Mac where another app has ⌥ space; fails_when=CoreLive takes ⌘ space instead, or the message has names of a programmer; no_claim=that macOS reports a taken key.
test('when another app has ⌥ space, the other keys are not those of macOS, and the message names them', () => {
  // Arrange / Act
  const { manager, showNotification } = startWithTakenKeys(['Alt+Space'])

  // Assert
  expect(manager.getRegisteredShortcuts().toggleLiveEditor).toBe(
    'Alt+Shift+Space',
  )
  expect(globalShortcut.register).not.toHaveBeenCalledWith(
    'CommandOrControl+Space',
    expect.anything(),
  )
  expect(showNotification).toHaveBeenCalledExactlyOnceWith(
    'LiveEditor has another key',
    'Another app uses ⌥ space. Until it is free, press ⌥⇧ space. You can choose other keys in Settings ▸ Shortcuts & sound.',
    { silent: true },
  )
})

// Value: protects=Paste and Undo in every other app; fails_when=CoreLive takes them because its own keys are taken; no_claim=keys that somebody chooses in config.json.
test.each([
  ['Alt+V', 'CommandOrControl+V', 'Alt+Shift+V'],
  ['Alt+Z', 'CommandOrControl+Z', 'Alt+Shift+Z'],
  ['Alt+D', 'CommandOrControl+D', 'Alt+Shift+D'],
])(
  'when another app has %s, CoreLive does not take %s but may take %s',
  (keys, common, free) => {
    // Arrange
    const { manager } = startWithTakenKeys([])

    // Act
    const alternatives = manager.generateAlternativeShortcuts(
      keys,
      'toggleLiveEditor',
    )

    // Assert
    expect(alternatives).toContain(free)
    expect(alternatives).not.toContain(common)
  },
)
