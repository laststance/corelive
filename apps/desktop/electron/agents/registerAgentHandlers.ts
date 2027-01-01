import { homedir, userInfo } from 'node:os'

import {
  app,
  clipboard,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron'

import { typedHandle } from '../ipc/typedHandle'

import { createAgentConnections } from './agentConnections'

/**
 * Connects Settings ▸ Connections with {@link createAgentConnections}. `main.ts` calls it once.
 *
 * These channels start programs of the person, so only the Settings window may use them.
 * @param settingsWindow - Finds the open Settings window.
 * @param isInApplicationsFolder - The rule of `applicationsFolder.ts`, so that the section asks for
 *   the move exactly when CoreLive offers it.
 * @example registerAgentHandlers(() => windowManager.getSettingsWindow(), () => !folder.place().needsMove)
 */
export function registerAgentHandlers(
  settingsWindow: () => BrowserWindow | null,
  isInApplicationsFolder: () => boolean,
): void {
  const { shell: loginShell, homedir: accountHome } = userInfo()
  const agents = createAgentConnections({
    resources: process.resourcesPath,
    isPackaged: app.isPackaged,
    isInApplicationsFolder,
    dataFolder: app.commandLine.hasSwitch('user-data-dir')
      ? app.getPath('userData')
      : null,
    // The agents follow HOME, which `app.getPath('home')` does not.
    home: homedir(),
    accountHome,
    shell: loginShell ?? '/bin/zsh',
    env: process.env,
  })

  /** Stops a call from any other window. */
  const assertSettings = (event: IpcMainInvokeEvent): void => {
    if (event.sender !== settingsWindow()?.webContents)
      throw new Error('Only Settings can reach the agents')
  }
  typedHandle('agents:list', async (event) => {
    assertSettings(event)
    return agents.list()
  })
  typedHandle('agents:change', async (event, id, isWanted) => {
    assertSettings(event)
    return agents.change(id, isWanted)
  })
  typedHandle('agents:openInstallPage', async (event, id) => {
    assertSettings(event)
    const page = agents.installPage(id)
    if (page === null) return false
    return shell.openExternal(page).then(
      () => true,
      () => false,
    )
  })
  typedHandle('agents:copy', (event, text) => {
    assertSettings(event)
    clipboard.writeText(text)
    return true
  })
}
