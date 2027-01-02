import type { LiveEditorAPI } from '@corelive/desktop-contract/electron-api'
import { contextBridge } from 'electron'

import { subscribeToMain, subscribeWithEarlyEvent } from './ipc/subscribeToMain'
import { typedInvoke } from './ipc/typedInvoke'
import { typedInvokeNow } from './ipc/typedInvokeNow'
import { isLocalEditorDocument } from './offline/localEditorOrigin'
import { createAppPlaceBridge } from './preload-shared/app-place-bridge'

// The dedicated sandbox preload exposes no remote networking, tokens, config, or filesystem.
if (process.isMainFrame && isLocalEditorDocument(window.location.href)) {
  const bridge: LiveEditorAPI = {
    workspace: {
      version: 1,
      snapshot: async () => typedInvoke('offline-editor-snapshot'),
      draft: async (generation, categoryId) =>
        typedInvoke('offline-editor-draft', generation, categoryId),
      draftNow: (generation, categoryId) =>
        typedInvokeNow('offline-editor-draft-now', generation, categoryId),
      command: async (generation, command) =>
        typedInvoke('offline-editor-command', generation, command),
      commandNow: (generation, command) =>
        typedInvokeNow('offline-editor-command-now', generation, command),
      keepUnsaved: async (generation, drafts) =>
        typedInvoke('offline-editor-keep-unsaved', generation, drafts),
      retry: async () => typedInvoke('offline-editor-retry'),
      details: async (generation, offset, limit) =>
        typedInvoke('offline-editor-details', generation, offset, limit),
      undoHistory: async (generation, offset, limit, search) =>
        typedInvoke(
          'offline-editor-undo-history',
          generation,
          offset,
          limit,
          search,
        ),
      finishedLine: async (generation, completionId) =>
        typedInvoke('offline-editor-finished-line', generation, completionId),
      recoveryCopies: async (generation, offset, limit) =>
        typedInvoke(
          'offline-editor-recovery-copies',
          generation,
          offset,
          limit,
        ),
      year: async (generation, query) =>
        typedInvoke('offline-editor-year', generation, query),
      yearDay: async (generation, query) =>
        typedInvoke('offline-editor-year-day', generation, query),
      signIn: async () => typedInvoke('offline-editor-sign-in'),
      openSettings: async () => typedInvoke('offline-editor-open-settings'),
      openDocumentation: async () =>
        typedInvoke('offline-editor-open-documentation'),
      showFiles: async (which) =>
        typedInvoke('offline-editor-show-files', which),
      syncDetails: async (generation) =>
        typedInvoke('offline-editor-sync-details', generation),
      copyWriting: async (generation, text) =>
        typedInvoke('offline-editor-copy', generation, text),
      export: async (generation) =>
        typedInvoke('offline-editor-export', generation),
      previewRecovery: async (generation) =>
        typedInvoke('offline-editor-preview-recovery', generation),
      recover: async (generation) =>
        typedInvoke('offline-editor-recover', generation),
      subscribe: (listener) =>
        subscribeToMain('offline-editor-changed', listener),
      onFlush: (listener) => subscribeToMain('offline-editor-flush', listener),
      onShown: (listener) => subscribeToMain('offline-editor-shown', listener),
      onFileOpened: (listener) =>
        subscribeToMain('offline-editor-file-opened', listener),
      onRevealed: (listener) =>
        subscribeToMain('offline-editor-revealed', listener),
      onOpenYear: subscribeWithEarlyEvent('offline-editor-open-year'),
      onOpenDetails: subscribeWithEarlyEvent('offline-editor-open-details'),
      onFinishLine: (listener) =>
        subscribeToMain('offline-editor-finish-line', listener),
      replyFlush: async (request, saved, openNoteId) =>
        typedInvoke('offline-editor-flush-result', request, saved, openNoteId),
    },
    place: createAppPlaceBridge(),
    update: {
      read: async () => typedInvoke('updater-line'),
      download: async (version) => typedInvoke('updater-download', version),
      restart: async () => typedInvoke('updater-quit-and-install'),
      dismiss: async (message) => typedInvoke('updater-dismiss-line', message),
      onChanged: (listener) =>
        subscribeToMain('updater-line-changed', listener),
    },
    hourCycle: process.argv.includes('--corelive-hour-cycle=h12')
      ? 'h12'
      : 'h23',
    window: {
      close: async () => typedInvoke('live-editor-window-hide'),
      getOpacity: async () => typedInvoke('live-editor-window-get-opacity'),
      setOpacity: async (value) => {
        await typedInvoke('live-editor-window-set-opacity', value)
      },
      getShortcut: async () => typedInvoke('live-editor-config-get-shortcut'),
      getBounds: async () => typedInvoke('live-editor-window-get-bounds'),
      setBounds: async (bounds) => {
        await typedInvoke('live-editor-window-set-bounds', bounds)
      },
    },
    spaces: {
      getVisibleOnAllWorkspaces: async () =>
        typedInvoke('live-editor-get-visible-on-all-workspaces'),
      setVisibleOnAllWorkspaces: async (enabled) =>
        typedInvoke('live-editor-set-visible-on-all-workspaces', enabled),
    },
  }
  contextBridge.exposeInMainWorld('liveEditorAPI', bridge)
  contextBridge.exposeInMainWorld('liveEditorEnv', {
    isElectron: true,
    isLiveEditor: true,
    platform: process.platform,
  })
}
