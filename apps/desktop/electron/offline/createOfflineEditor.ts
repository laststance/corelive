import { join } from 'node:path'

import { app, dialog, session } from 'electron'

import type { ConfigManager } from '../ConfigManager'
import { log } from '../logger'
import type { WindowManager } from '../WindowManager'

import {
  askWasDeleted,
  createMcpAccountClient,
  createSyncTransport,
} from './createSyncTransport'
import { endLocalSession } from './localSessionEnd'
import { NoteFiles } from './NoteFiles'
import { OfflineEditorController } from './OfflineEditorController'
import { OfflineEditorIPC } from './OfflineEditorIPC'
import { TokenBroker } from './TokenBroker'

/** Creates the single native workspace owner before any renderer loads.
 * Main calls once; reopening a panel reuses this runtime and its account actors.
 * @example const runtime = createOfflineEditor(windows, config, mainDirectory)
 */
export function createOfflineEditor(
  windows: WindowManager,
  config: ConfigManager,
  mainDirectory: string,
  deps: ConstructorParameters<typeof OfflineEditorIPC>[2],
) {
  const origin = windows.getDashboardOrigin()
  const broker = new TokenBroker({
    origin,
    preload: join(mainDirectory, '..', 'preload', 'preload-offline-auth.cjs'),
  })
  const controller: OfflineEditorController = new OfflineEditorController({
    directory: join(app.getPath('userData'), 'offline'),
    workerScript: join(mainDirectory, 'workspace-worker.cjs'),
    broker,
    transport: (token) => createSyncTransport(origin, token),
    mcpClient: (token) => createMcpAccountClient(origin, token),
    wasDeleted: async (accountId) => askWasDeleted(origin, accountId),
    legacyNotes: () =>
      config.get<Record<string, string>>('liveEditor.notes', {}),
    requestFlush: async (generation) => ipc.flush(generation),
    releaseEditorBarrier: () => ipc.shown(),
    // The windows that can hold a sign-in use the default session, so this is the one to clear.
    endLocalSession: async () =>
      endLocalSession({
        session: session.defaultSession,
        dashboardOrigin: origin,
        log: (line) => log.info(line),
      }),
    log: (line) => log.info(line),
    onSnapshot: (snapshot) => ipc.publish(snapshot),
  })
  const ipc: OfflineEditorIPC = new OfflineEditorIPC(windows, controller, deps)
  ipc.register()
  windows.setBeforeEditorHide(
    async () =>
      (await ipc.saveTyped(controller.getSnapshot().generation, 'hide')).saved,
  )
  windows.setOnEditorShown(() => {
    ipc.shown()
    ipc.revealed()
    if (controller.getSnapshot().phase === 'ready') controller.retrySync()
  })
  const noteFiles = new NoteFiles({
    controller,
    flush: async (generation) => ipc.saveTyped(generation, 'file'),
    dialogs: dialog,
    getEditorWindow: () => windows.getLiveEditorWindow(),
    showOpened: () => {
      windows.showLiveEditor()
      ipc.fileOpened()
    },
    documentsDirectory: () => app.getPath('documents'),
  })
  return { controller, ipc, noteFiles }
}
