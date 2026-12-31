import type { WebContents } from 'electron'

import { typedSend } from './ipc/typedSend'
import { isLocalEditorDocument } from './offline/localEditorOrigin'

/**
 * Takes the last step of a window back, or does it again.
 *
 * LiveEditor has steps that Chromium does not know, such as a finished line, so it is asked itself. Every other
 * window has the steps of its fields. Edit ▸ Undo and Redo call it, and so do the two tools for agents.
 * @param contents - The page of the window.
 * @example requestStep(window.webContents, 'undo')
 */
export function requestStep(
  contents: WebContents,
  step: 'undo' | 'redo',
): void {
  if (isLocalEditorDocument(contents.getURL()))
    typedSend(contents, 'offline-editor-step', step)
  else contents[step]()
}
