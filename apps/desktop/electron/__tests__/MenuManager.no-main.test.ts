import { dialog, Menu, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ConfigManager } from '../ConfigManager'
import { MenuManager } from '../MenuManager'
import type { WindowManager } from '../WindowManager'

// vitest hoists every vi.mock above the imports, so the electron + electron-updater
// + logger stubs are installed before MenuManager resolves at module load.
// Menu.buildFromTemplate captures the template each build produces, and
// setApplicationMenu records that a menu was actually installed — both let the
// test assert on the built menu rather than the native menu bar it can't see.
vi.mock('electron', () => ({
  app: {
    getName: vi.fn(() => 'CoreLive'),
    getVersion: vi.fn(() => '1.2.3'),
    quit: vi.fn(),
  },
  BrowserWindow: { getFocusedWindow: vi.fn(() => null) },
  dialog: {
    showMessageBox: vi.fn(),
  },
  Menu: {
    buildFromTemplate: vi.fn((template) => ({ template })),
    setApplicationMenu: vi.fn(),
  },
  shell: { openExternal: vi.fn(async () => {}) },
}))

vi.mock('electron-updater', () => ({
  autoUpdater: { on: vi.fn() },
}))

vi.mock('../logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

/** Read the template array from the most recent Menu.buildFromTemplate call. */
function lastBuiltTemplate(): MenuItemConstructorOptions[] {
  const calls = vi.mocked(Menu.buildFromTemplate).mock.calls
  return calls[calls.length - 1]![0] as MenuItemConstructorOptions[]
}

/**
 * Collects every menu item label across the whole submenu tree so a test can
 * assert which items exist — and which retired ones do not — regardless of depth.
 *
 * @param items - A menu template (or a nested submenu) array.
 * @returns Every defined `label` found, depth-first.
 * @example
 * collectLabels([{ label: 'File', submenu: [{ label: 'New Line' }] }])
 * // => ['File', 'New Line']
 */
function collectLabels(items: MenuItemConstructorOptions[]): string[] {
  const labels: string[] = []
  for (const item of items) {
    if (typeof item.label === 'string') {
      labels.push(item.label)
    }
    if (Array.isArray(item.submenu)) {
      labels.push(...collectLabels(item.submenu))
    }
  }
  return labels
}

/**
 * Finds the first menu item with the given label anywhere in the submenu tree,
 * so a test can assert a nested item's `enabled` state.
 * @param items - A menu template (or a nested submenu) array.
 * @param label - The visible label to search for.
 * @returns The matching item, or undefined if none is found.
 * @example
 * findItemByLabel(template, 'Settings...')?.click // => the app-menu Settings handler
 */
function findItemByLabel(
  items: MenuItemConstructorOptions[],
  label: string,
): MenuItemConstructorOptions | undefined {
  for (const item of items) {
    if (item.label === label) {
      return item
    }
    if (Array.isArray(item.submenu)) {
      const found = findItemByLabel(item.submenu, label)
      if (found) {
        return found
      }
    }
  }
  return undefined
}

/**
 * Builds a WindowManager stub exposing only what the menu's click handlers read
 * (none of which run during a build) — the menu builds purely from static items,
 * so the stub just satisfies `initialize`'s parameter type.
 * @returns A WindowManager-shaped stub.
 */
function createStubWindowManager(): WindowManager {
  return {
    getDashboardOrigin: vi.fn(() => 'https://corelive.app'),
    openSettings: vi.fn(),
    toggleLiveEditor: vi.fn(),
    showLiveEditor: vi.fn(),
  } as unknown as WindowManager
}

describe('MenuManager builds the application menu without a main window', () => {
  beforeEach(() => {
    vi.mocked(Menu.buildFromTemplate).mockClear()
    vi.mocked(Menu.setApplicationMenu).mockClear()
    vi.mocked(dialog.showMessageBox).mockClear()
    vi.mocked(shell.openExternal).mockClear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // Value: protects=other apps stay visible while writing; fails_when=the item gets a shortcut again,
  // also when the key is left out and Electron adds its own; no_claim=the native item, checked in the VM.
  test('Hide Others stays in the menu without a keyboard shortcut', () => {
    // Arrange — the app menu exists on macOS only, and CI runs these tests on Linux.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
    const menuManager = new MenuManager()

    // Act
    menuManager.initialize(
      createStubWindowManager(),
      {} as unknown as ConfigManager,
    )

    // Assert
    const template = lastBuiltTemplate()
    expect(findItemByLabel(template, 'Hide Others')).toMatchObject({
      role: 'hideOthers',
      accelerator: '',
    })
    expect(findItemByLabel(template, 'Hide CoreLive')).toMatchObject({
      role: 'hide',
      accelerator: 'Command+H',
    })
  })

  // Value: protects=a person who asks for help lands on the help; fails_when=an item opens another page, such as
  // the README it had before; no_claim=that the pages answer, which the website's own tests cover.
  test.each([
    ['Learn More', 'https://www.corelive.app/'],
    ['Documentation', 'https://www.corelive.app/help'],
    ['Report Issue', 'https://github.com/laststance/corelive/issues'],
  ])('Help > %s opens %s', (label, address) => {
    // Arrange
    const menuManager = new MenuManager()
    menuManager.initialize(
      createStubWindowManager(),
      {} as unknown as ConfigManager,
    )
    const help = findItemByLabel(lastBuiltTemplate(), 'Help')!
      .submenu as MenuItemConstructorOptions[]

    // Act
    ;(findItemByLabel(help, label)!.click as () => void)()

    // Assert
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith(address)
  })

  // Value: protects=the usual file keys work on the selected note; fails_when=an item has another key or another
  // action, or a click before the workspace exists throws; no_claim=the keys themselves, checked in the VM.
  test('the File menu opens and saves files with the usual shortcuts', () => {
    // Arrange
    const noteFiles = {
      open: vi.fn(async () => undefined),
      save: vi.fn(async () => undefined),
      saveAs: vi.fn(async () => undefined),
    }
    let files: typeof noteFiles | null = null
    const menuManager = new MenuManager(undefined, () => files)
    menuManager.initialize(
      createStubWindowManager(),
      {} as unknown as ConfigManager,
    )
    const template = lastBuiltTemplate()
    const click = (label: string): void =>
      (findItemByLabel(template, label)!.click as () => void)()

    const calls = (): number[] => [
      noteFiles.open.mock.calls.length,
      noteFiles.save.mock.calls.length,
      noteFiles.saveAs.mock.calls.length,
    ]

    // Act / Assert — before the workspace exists a click does nothing.
    click('Save to File')
    files = noteFiles
    expect(calls()).toEqual([0, 0, 0])

    // Act / Assert — each item runs its own action.
    click('Open File…')
    expect(calls()).toEqual([1, 0, 0])
    click('Save to File')
    expect(calls()).toEqual([1, 1, 0])
    click('Save to File As…')
    expect(calls()).toEqual([1, 1, 1])
    expect(
      ['Open File…', 'Save to File', 'Save to File As…'].map(
        (label) => findItemByLabel(template, label)?.accelerator,
      ),
    ).toEqual(['CmdOrCtrl+O', 'CmdOrCtrl+S', 'Shift+CmdOrCtrl+S'])
  })

  test('installs the full menu with the retired main-window-only items entirely absent', () => {
    // Arrange: companion mode — there is no main window to host the menu,
    // and `initialize` takes no main-window reference at all.
    const menuManager = new MenuManager()
    const stubConfigManager = {} as unknown as ConfigManager

    // Act: the menu must still build (post-main-retirement / signed-out launch).
    const buildMenu = (): void =>
      menuManager.initialize(createStubWindowManager(), stubConfigManager)

    // Assert: it builds and installs a real menu.
    expect(buildMenu).not.toThrow()
    expect(Menu.setApplicationMenu).toHaveBeenCalledTimes(1)

    // ...with the standard top-level menus present (not collapsed to a shell)...
    const template = lastBuiltTemplate()
    const topLevelLabels = template.map((item) => item.label)
    expect(topLevelLabels).toEqual(
      expect.arrayContaining(['File', 'View', 'Window', 'Help']),
    )

    // ...and no resurrected "Show Main Window" item the retired main left behind.
    expect(collectLabels(template)).not.toContain('Show Main Window')

    // ...and the main-renderer-only actions (Import/Export/Find drove the main
    // renderer over `menu-action`, a channel with no renderer caller left) are
    // gone from the menu entirely — not merely disabled, since a permanently
    // dead click handler is worse than no item at all.
    expect(findItemByLabel(template, 'Import Tasks...')).toBeUndefined()
    expect(findItemByLabel(template, 'Export Tasks...')).toBeUndefined()
    expect(findItemByLabel(template, 'Find')).toBeUndefined()
  })

  test('opens Settings from the app menu without exposing the retired Preferences label', () => {
    // Arrange: initialize the manager so the app-menu click can reach WindowManager.
    const menuManager = new MenuManager()
    const stubWindowManager = createStubWindowManager()
    const stubConfigManager = {} as unknown as ConfigManager
    menuManager.initialize(stubWindowManager, stubConfigManager)
    const appMenu = menuManager.createAppMenu()

    // Act: click the visible Settings item from the native app menu.
    const settingsItem = findItemByLabel([appMenu], 'Settings...')
    ;(settingsItem?.click as () => void)?.()

    // Assert: the renamed label is visible, the retired label is absent, and
    // the click reaches the dedicated Settings window exactly once.
    expect(settingsItem).toBeDefined()
    expect(collectLabels([appMenu])).not.toContain('Preferences...')
    expect(stubWindowManager.openSettings).toHaveBeenCalledTimes(1)
  })

  test('File > New Line shows the desktop LiveEditor panel once and never opens the browser', () => {
    // Arrange
    const menuManager = new MenuManager()
    const stubWindowManager = createStubWindowManager()
    menuManager.initialize(stubWindowManager, {} as unknown as ConfigManager)
    const newTaskItem = findItemByLabel(lastBuiltTemplate(), 'New Line')

    // Act: invoke the real template item's click handler.
    ;(newTaskItem?.click as () => void)?.()

    // Assert
    expect(stubWindowManager.showLiveEditor).toHaveBeenCalledTimes(1)
    expect(shell.openExternal).not.toHaveBeenCalled()
  })

  test('File > New Line with the panel already visible keeps it open instead of toggling it hidden', () => {
    // Arrange: a visible panel must stay visible; toggle/hide would close it.
    const menuManager = new MenuManager()
    const stubWindowManager = createStubWindowManager()
    menuManager.initialize(stubWindowManager, {} as unknown as ConfigManager)
    const newTaskItem = findItemByLabel(lastBuiltTemplate(), 'New Line')

    // Act
    ;(newTaskItem?.click as () => void)?.()

    // Assert
    expect(stubWindowManager.showLiveEditor).toHaveBeenCalledTimes(1)
    expect(stubWindowManager.toggleLiveEditor).not.toHaveBeenCalled()
  })

  // Value: protects=a way to finish a line without its key; fails_when=the item does nothing, or opens the browser; no_claim=what LiveEditor does with it, see OfflineEditorIPC.test.ts and finished-lines.test.ts.
  test('Edit > Finish the Line asks LiveEditor for it once', () => {
    // Arrange
    const finishLine = vi.fn()
    const menuManager = new MenuManager(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      finishLine,
    )
    menuManager.initialize(
      createStubWindowManager(),
      {} as unknown as ConfigManager,
    )

    // Act
    ;(
      findItemByLabel(lastBuiltTemplate(), 'Finish the Line')
        ?.click as () => void
    )?.()

    // Assert
    expect(finishLine).toHaveBeenCalledOnce()
  })

  test('About dialog first line describes writing in LiveEditor, not a TODO application', () => {
    // Arrange
    const menuManager = new MenuManager()
    menuManager.initialize(
      createStubWindowManager(),
      {} as unknown as ConfigManager,
    )

    // Act
    menuManager.showAboutDialog()

    // Assert
    const options = vi.mocked(dialog.showMessageBox).mock.calls[0]?.[0]
    expect(options).toMatchObject({
      detail: expect.stringMatching(
        /^Write tasks in LiveEditor, check them off, and see every finished line on your Activity Heatmap\.\n/,
      ),
    })
    expect(options).not.toMatchObject({
      detail: expect.stringContaining('TODO'),
    })
  })
})

// Value: protects=finding the keys that work; fails_when=the window leaves out a file command, names a key that does nothing or a key of another system, or keeps the old key after a change; no_claim=that macOS runs the menu's keys.
test('the shortcuts window names the keys of the menu and the one chosen for LiveEditor', () => {
  // Arrange
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
  const keys: Record<string, string> = {
    'shortcuts.toggleLiveEditor': 'Shift+Alt+Space',
    'shortcuts.toggleLiveEditorSecondary': 'lone-modifier:rightOption',
    'shortcuts.newTask': 'CommandOrControl+N',
  }
  const manager = new MenuManager()
  manager.initialize(
    {} as WindowManager,
    {
      get: (path: string, fallback: unknown) => keys[path] ?? fallback,
    } as unknown as ConfigManager,
  )

  // Act
  manager.showKeyboardShortcuts()

  // Assert
  const { detail } = vi.mocked(dialog.showMessageBox).mock
    .lastCall![0] as unknown as { detail: string }
  expect(detail.split('\n')).toEqual([
    'Command + Return: Finish the line',
    'Command + Z: Undo',
    'Shift + Command + Z: Redo',
    'Command + D: Details',
    'Command + F: Search finished lines',
    'Command + Y: Your year',
    'Shift + Option + Space: Show or Hide LiveEditor',
    'Right ⌥: Show or Hide LiveEditor',
    'Command + N: New Line',
    'Command + ,: Settings...',
    'Command + H: Hide CoreLive',
    'Command + Q: Quit CoreLive',
    'Command + O: Open File…',
    'Command + S: Save to File',
    'Shift + Command + S: Save to File As…',
    'Command + R: Reload',
    'Command + Shift + R: Force Reload',
    'Option + Command + I: Toggle Developer Tools',
    'Command + 0: Actual Size',
    'Command + Plus: Zoom In',
    'Command + Minus: Zoom Out',
    'Control + Command + F: Toggle Fullscreen',
    'Command + M: Minimize',
    'Command + W: Close',
    'Command + /: Keyboard Shortcuts',
    '',
    'You can change the keys for LiveEditor in Settings → Shortcuts & sound.',
  ])
})

// Value: protects=a person without an open LiveEditor who should hear of an update; fails_when=the item still says "Check for Updates..." although a version is known, or it looks again in place of leading to the page with the buttons.
test('the app menu names a version that was found and leads to its buttons in Settings', () => {
  // Arrange
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
  const openUpdates = vi.fn()
  const manualCheckForUpdates = vi.fn(async () => undefined)
  const menuManager = new MenuManager(
    async () => ({ manualCheckForUpdates }),
    undefined,
    undefined,
    undefined,
    undefined,
    openUpdates,
  )
  menuManager.initialize({} as WindowManager, {} as unknown as ConfigManager)

  // Act
  menuManager.showUpdate('0.38.0')
  const item = findItemByLabel(
    lastBuiltTemplate(),
    'Update to CoreLive 0.38.0 Alpha...',
  )
  ;(item?.click as () => void)()

  // Assert
  expect(openUpdates).toHaveBeenCalledTimes(1)
  expect(manualCheckForUpdates).not.toHaveBeenCalled()
  expect(
    findItemByLabel(lastBuiltTemplate(), 'Check for Updates...'),
  ).toBeUndefined()

  // Act: the server took the version back.
  menuManager.showUpdate(null)

  // Assert
  expect(
    findItemByLabel(lastBuiltTemplate(), 'Check for Updates...'),
  ).toBeDefined()
})

// Value: protects=the year can be opened from the menu bar; fails_when=the item is gone or does nothing;
// no_claim=what opens, see OfflineEditorIPC.test.ts.
test('View ▸ Your Year opens the year', () => {
  // Arrange
  const openYear = vi.fn()
  const menuManager = new MenuManager(undefined, () => null, openYear)
  menuManager.initialize({} as WindowManager, {} as unknown as ConfigManager)

  // Act
  ;(findItemByLabel(lastBuiltTemplate(), 'Your Year')?.click as () => void)()

  // Assert
  expect(openYear).toHaveBeenCalledTimes(1)
})
