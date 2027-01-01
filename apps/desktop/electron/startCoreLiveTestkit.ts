/**
 * Starts the windows of CoreLive on the Mac of `macTestkit.ts`. It is a file of its own, because `WindowManager`
 * needs the stand-in for `electron` first.
 */
import type { ConfigManager } from './ConfigManager'
import { electronOfMac, find, type StandInWindow } from './macTestkit'
import { WindowManager } from './WindowManager'

/** Starts CoreLive with the settings that the person has saved.
 * @example const windows = startCoreLive({ 'liveEditor.alwaysOnTop': true })
 */
export function startCoreLive(
  saved: Record<string, unknown> = {},
): WindowManager {
  const config = {
    get: (key: string, fallback?: unknown) => saved[key] ?? fallback,
    set: () => true,
    getSection: () => ({}),
  } as unknown as ConfigManager
  const windows = new WindowManager('https://corelive.app', config, null)
  windows.followAppSwitches(electronOfMac.app as unknown as Electron.App)
  return windows
}

/** The person opens LiveEditor and writes in it.
 * @example const liveEditor = writeInLiveEditor(windows)
 */
export function writeInLiveEditor(windows: WindowManager): StandInWindow {
  windows.showLiveEditor()
  const liveEditor = find('index.html')
  liveEditor.finishLoading()
  return liveEditor
}
