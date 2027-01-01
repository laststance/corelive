import { shell } from 'electron'

import { log } from '../logger'

/**
 * Opens the CoreLive config file in the user's default application for `.json`.
 * Triggered from Settings → General → "Open config.json". Without an app for such files, the Finder shows it.
 *
 * @param configPath - Absolute path from `ConfigManager.provideFile()`.
 * @example
 * await openConfigFile('/Users/me/Library/Application Support/CoreLive/config.json')
 */
export async function openConfigFile(configPath: string): Promise<void> {
  const error = await shell.openPath(configPath)
  if (error) {
    log.error('Failed to open config file:', error)
    shell.showItemInFolder(configPath)
  }
}
