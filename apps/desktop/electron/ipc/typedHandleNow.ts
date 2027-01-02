import type { IPCChannelNow, IPCChannels } from '@corelive/desktop-contract/ipc'
import { ipcMain, type IpcMainEvent } from 'electron'

import { log } from '../logger'

import { IPC_ARG_SCHEMAS } from './ipc-schemas'
import type { ArgsOf } from './types'

/** How long a page stands still at most. The storage worker answers in a few milliseconds, also while it saves. */
const ANSWER_LIMIT_MS = 5_000

/**
 * Answers a page that stands still for it, see {@link typedInvokeNow}. {@link OfflineEditorIPC} registers both channels.
 *
 * It always answers, because the page could do nothing any more otherwise: null for a refused caller, for arguments
 * that are not valid, for an error and after {@link ANSWER_LIMIT_MS}.
 *
 * @param handler - Checks its caller itself, like those of {@link typedHandle}.
 * @example typedHandleNow('offline-editor-draft-now', async (event, generation, categoryId) => read(categoryId))
 */
export function typedHandleNow<C extends IPCChannelNow>(
  channel: C,
  handler: (
    event: IpcMainEvent,
    ...args: ArgsOf<C>
  ) => Promise<IPCChannels[C]['response']>,
): void {
  ipcMain.on(channel, (event, ...input: unknown[]) => {
    const limit = setTimeout(() => answer(null), ANSWER_LIMIT_MS)
    const answer = (value: IPCChannels[C]['response']): void => {
      clearTimeout(limit)
      event.returnValue = value
    }
    const run = async (): Promise<IPCChannels[C]['response']> =>
      // The schema of a channel gives exactly its arguments.
      handler(event, ...(IPC_ARG_SCHEMAS[channel].parse(input) as ArgsOf<C>))
    void run().then(answer, (error: unknown) => {
      log.warn(`A page got no answer on '${channel}'`, error)
      answer(null)
    })
  })
}
