import type { IPCChannelNow, IPCChannels } from '@corelive/desktop-contract/ipc'
import { ipcRenderer } from 'electron'

import type { ArgsOf } from './types'

/**
 * Asks main like {@link typedInvoke}, and keeps the page standing still until the answer is there.
 *
 * Chromium keeps the keys that are pressed meanwhile, and gives them in their order to the field that has the focus
 * afterwards. So LiveEditor opens another note before the next letter arrives. Use it for nothing else: a page that
 * stands still draws nothing.
 *
 * @returns The answer of {@link typedHandleNow}, which is null after a limit of time.
 * @example typedInvokeNow('offline-editor-draft-now', generation, categoryId)
 */
export function typedInvokeNow<C extends IPCChannelNow>(
  channel: C,
  ...args: ArgsOf<C>
): IPCChannels[C]['response'] {
  return ipcRenderer.sendSync(channel, ...args) as IPCChannels[C]['response']
}
