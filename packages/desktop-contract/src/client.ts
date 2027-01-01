import type { ElectronAPI, LiveEditorSettingsAPI } from './electron-api'

/**
 * @fileoverview Electron Environment Detection
 *
 * The login window of the Mac app loads a page of the website. That page asks here whether
 * it runs in the login window or in a browser.
 */

/**
 * Check if running in Electron environment.
 *
 * Detects Electron by checking for window.electronAPI, which the Settings and
 * login window preloads expose.
 *
 * @returns true if running in an Electron window with electronAPI, false otherwise
 * @example
 * isElectronEnvironment() // => true (in Electron)
 * isElectronEnvironment() // => false (in browser)
 */
export const isElectronEnvironment = (): boolean => {
  return (
    typeof window !== 'undefined' && typeof window.electronAPI !== 'undefined'
  )
}

/**
 * Returns the main Settings LiveEditor bridge while web and desktop releases cross versions independently.
 * @returns The available Settings bridge, or undefined outside a compatible Electron main renderer.
 * @example await getLiveEditorSettingsAPI()?.setOpacity(0.85)
 */
export const getLiveEditorSettingsAPI = ():
  LiveEditorSettingsAPI | undefined => {
  if (typeof window === 'undefined') return undefined
  const electronAPI: ElectronAPI | undefined = window.electronAPI
  return electronAPI?.liveEditor ?? electronAPI?.brainDump
}
