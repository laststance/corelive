/**
 * @fileoverview The LiveEditor window settings that the Settings page reaches through its preload.
 *
 * Value: protects=each switch reads and writes its own setting; fails_when=a method calls another setting's
 * channel or drops the value; no_claim=main's handlers, whose arguments ipc-contract.test.ts covers.
 */
import type { SettingsWindowAPI } from '@corelive/desktop-contract/offline-editor-api'
import { beforeAll, beforeEach, expect, test, vi } from 'vitest'

const { expose, invoke } = vi.hoisted(() => ({
  expose: vi.fn(),
  invoke: vi.fn(),
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: expose },
  ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn() },
}))

let panels: SettingsWindowAPI['floatingPanels']

beforeAll(async () => {
  // The preload exposes nothing outside the main frame of the bundled Settings page.
  Object.defineProperty(process, 'isMainFrame', {
    configurable: true,
    value: true,
  })
  vi.stubGlobal('window', {
    location: new URL('corelive-editor://app/settings.html'),
  })
  await import('../preload-settings')
  vi.unstubAllGlobals()
  Reflect.deleteProperty(process, 'isMainFrame')
  const [name, api] = expose.mock.calls[0] as [string, SettingsWindowAPI]
  expect(name).toBe('settingsAPI')
  panels = api.floatingPanels
})
beforeEach(() => invoke.mockReset())

test.each([
  [
    'Keep on top',
    'getLiveEditorAlwaysOnTop',
    'setLiveEditorAlwaysOnTop',
    'live-editor-window-get-always-on-top',
    'live-editor-window-set-always-on-top',
  ],
  [
    'Hide when switching apps',
    'getLiveEditorHideOnAppSwitch',
    'setLiveEditorHideOnAppSwitch',
    'live-editor-window-get-hide-on-app-switch',
    'live-editor-window-set-hide-on-app-switch',
  ],
] as const)(
  'the "%s" switch reads and writes its own setting',
  async (_label, read, write, readChannel, writeChannel) => {
    // Arrange
    invoke.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

    // Act
    const before = await panels[read]()
    const after = await panels[write](true)

    // Assert
    expect(before).toBe(false)
    expect(after).toBe(true)
    expect(invoke.mock.calls).toEqual([[readChannel], [writeChannel, true]])
  },
)
