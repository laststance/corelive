// @vitest-environment happy-dom
/**
 * Every place of the Mac app where the name stands as a mark, or where a person reads a version.
 *
 * Each one has to say "Alpha". `applicationsFolder.test.ts` has the two sentences of the move to
 * Applications. ESLint finds a text that gets a version without the word.
 */
import '@testing-library/jest-dom/vitest'
import type { OfflineEditorAPI } from '@corelive/desktop-contract/offline-editor-api'
import { cleanup, render, screen } from '@testing-library/react'
import { app, dialog, Menu } from 'electron'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'

import { AutoUpdater } from '../electron/AutoUpdater'
import type { ConfigManager } from '../electron/ConfigManager'
import type { EditorRuntime } from '../electron/mcp/editorActions'
import {
  runNativeAction,
  type NativeActionContext,
} from '../electron/mcp/nativeActions'
import { parseMcpCall } from '../electron/mcp/tools'
import { MenuManager } from '../electron/MenuManager'
import { SystemTrayManager } from '../electron/SystemTrayManager'
import type { WindowManager } from '../electron/WindowManager'

import { NativeStateScene } from './NativeStateScene'
import { AppUpdateSettings } from './settings/AppUpdateSettings'

/** What the server of the updates says, and what macOS says about a package. */
const { fromServer, fromMac, downloadUpdate, ProgressWindow } =
  await vi.hoisted(async () => {
    const { EventEmitter } = await import('node:events')
    return {
      fromServer: new EventEmitter(),
      fromMac: new EventEmitter(),
      downloadUpdate: vi.fn(async (): Promise<string[]> => []),
      /** The window with the percentage, which has no version. */
      ProgressWindow: class extends EventEmitter {
        static getFocusedWindow = (): null => null
        isDestroyed = (): boolean => false
        setIgnoreMouseEvents = (): void => undefined
        loadURL = async (): Promise<void> => undefined
        destroy = (): void => undefined
      },
    }
  })

vi.mock('electron', () => ({
  autoUpdater: fromMac,
  app: {
    getName: () => 'CoreLive',
    getVersion: () => '0.37.0',
    setAboutPanelOptions: vi.fn(),
    showAboutPanel: vi.fn(),
    // Somebody uses another app.
    isActive: () => false,
  },
  BrowserWindow: ProgressWindow,
  screen: {
    getPrimaryDisplay: () => ({
      workArea: { x: 0, y: 0, width: 1440, height: 900 },
    }),
  },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 1 })) },
  ipcMain: { handle: vi.fn() },
  Menu: {
    buildFromTemplate: (template: unknown) => template,
    setApplicationMenu: vi.fn(),
  },
  shell: {},
}))
vi.mock('electron-updater', () => ({
  autoUpdater: Object.assign(fromServer, { downloadUpdate }),
}))
vi.mock('../electron/logger', () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

const NOTE =
  'CoreLive is in alpha: it changes often, and a new version can work differently. Your notes stay in a file on your Mac.'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

test('the first window says "CoreLive Alpha"', () => {
  // Arrange / Act
  render(
    <NativeStateScene
      snapshot={{ phase: 'opening', generation: 1 }}
      host={{} as OfflineEditorAPI}
      close={async () => undefined}
    />,
  )

  // Assert
  expect(screen.getByText('CoreLive')).toBeVisible()
  expect(screen.getByText('CoreLive')).toHaveTextContent(/^CoreLive Alpha$/)
})

test('Settings ▸ Updates names the running version with the stage', async () => {
  // Arrange
  vi.stubGlobal('settingsAPI', {
    app: { getVersion: async () => '0.37.0' },
    updater: { getStatus: async () => new Promise(() => undefined) },
  })

  // Act
  render(<AppUpdateSettings />)

  // Assert
  expect(
    await screen.findByText("You're running CoreLive 0.37.0 Alpha."),
  ).toBeVisible()
})

test('the About window of the menu names the stage once and says what it means', () => {
  // Arrange
  const menu = new MenuManager()
  menu.initialize({} as WindowManager, {} as ConfigManager)

  // Act
  menu.showAboutDialog()

  // Assert
  expect(dialog.showMessageBox).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      message: 'CoreLive 0.37.0 Alpha',
      detail: expect.stringContaining(`\n\n${NOTE}\n\n`),
    }),
  )
})

test('the About window that an agent opens says the same', async () => {
  // Act
  await runNativeAction(
    {
      menu: () => ({}),
      windows: { stopFloatingWhileHidden: () => undefined },
    } as unknown as NativeActionContext,
    {} as EditorRuntime,
    parseMcpCall('open_about', {}),
  )

  // Assert
  expect(app.setAboutPanelOptions).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      applicationName: 'CoreLive',
      applicationVersion: '0.37.0 Alpha',
      credits: expect.stringMatching(new RegExp(`\n\n${NOTE}$`)),
    }),
  )
})

test('each sentence about an update names the new version with the stage', async () => {
  // Arrange
  const updater = new AutoUpdater(undefined, false)
  const say = (): string | undefined => updater.getLine()?.message
  downloadUpdate.mockRejectedValueOnce(new Error('connection reset'))

  // Act / Assert
  fromServer.emit('update-available', { version: '0.38.0' })
  expect(say()).toBe('CoreLive 0.38.0 Alpha is available')
  updater.startAvailableDownload()
  expect(say()).toBe('Downloading CoreLive 0.38.0 Alpha…')
  await vi.waitFor(() =>
    expect(say()).toBe('CoreLive 0.38.0 Alpha was not downloaded'),
  )
  updater.startAvailableDownload()
  fromMac.emit('update-downloaded')
  await vi.waitFor(() => expect(say()).toBe('CoreLive 0.38.0 Alpha is ready'))
})

test('the app menu and the menu of the icon name the new version with the stage', () => {
  // Arrange
  const platform = vi
    .spyOn(process, 'platform', 'get')
    .mockReturnValue('darwin')
  onTestFinished(() => platform.mockRestore())
  const menu = new MenuManager()
  menu.initialize({} as WindowManager, {} as ConfigManager)
  const tray = new SystemTrayManager({} as WindowManager)
  const setContextMenu = vi.fn()
  ;(tray as unknown as { tray: unknown }).tray = {
    isDestroyed: () => false,
    setContextMenu,
  }

  // Act
  menu.showUpdate('0.38.0')
  tray.showUpdate('0.38.0', () => undefined)

  // Assert
  expect(
    JSON.stringify(vi.mocked(Menu.setApplicationMenu).mock.lastCall),
  ).toContain('"label":"Update to CoreLive 0.38.0 Alpha..."')
  expect(JSON.stringify(setContextMenu.mock.lastCall)).toContain(
    '"label":"Update to CoreLive 0.38.0 Alpha..."',
  )
})

// Value: protects=programs that compare versions; fails_when=the word for people reaches an agent; no_claim=the version of the MCP server, which comes from package.json.
test('an agent reads the version without the word', async () => {
  // Act
  const answer = await runNativeAction(
    {
      updater: async () => ({ getUpdateStatus: () => ({}) }),
      windows: {},
    } as unknown as NativeActionContext,
    {} as EditorRuntime,
    parseMcpCall('read_update_status', {}),
  )

  // Assert
  expect(answer).toMatchObject({ version: '0.37.0' })
})
