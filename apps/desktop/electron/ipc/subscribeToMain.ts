import type {
  IPCEventChannel,
  IPCEventChannels,
} from '@corelive/desktop-contract/ipc'
import { ipcRenderer, type IpcRendererEvent } from 'electron'

/** Removes Electron's event object from the bridge and returns scoped listener cleanup.
 * Called by capability preloads for main-owned events; renderer code never receives IPC itself.
 * @example subscribeToMain('offline-editor-changed', renderSnapshot)
 */
export function subscribeToMain<C extends IPCEventChannel>(
  channel: C,
  callback: (payload: IPCEventChannels[C]) => void,
): () => void {
  const listener = (
    _event: IpcRendererEvent,
    payload: IPCEventChannels[C],
  ): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** Keeps an event that main sends before the page listens, and gives it to the first listener.
 * A page that has just loaded runs its effects a moment after main sees the end of the load. The preload calls this
 * while it starts, so View ▸ Your Year is not lost in that moment.
 * @returns A subscribe function like {@link subscribeToMain}, bound to the channel.
 * @example const onOpenYear = subscribeWithEarlyEvent('offline-editor-open-year')
 */
export function subscribeWithEarlyEvent<C extends IPCEventChannel>(
  channel: C,
): (callback: (payload: IPCEventChannels[C]) => void) => () => void {
  let early: { payload: IPCEventChannels[C] } | null = null
  const stopWaiting = subscribeToMain(channel, (payload) => {
    early = { payload }
  })
  return (callback) => {
    stopWaiting()
    const missed = early
    early = null
    if (missed) callback(missed.payload)
    return subscribeToMain(channel, callback)
  }
}
