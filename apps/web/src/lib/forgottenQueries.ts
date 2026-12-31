/** Opened on the first use, because the server has no other tabs. */
let channel: BroadcastChannel | undefined

/** The one channel of this tab. A channel never hears its own messages, so a tab does not answer itself. */
function openChannel(): BroadcastChannel {
  channel ??= new BroadcastChannel('corelive-queries-forgotten')
  return channel
}

/**
 * Tells the other tabs of this browser to forget the finished lines, after logging out or deleting.
 *
 * `useForgetQueries` calls it. It needs no room in the storage, unlike a change of an entry there.
 * @example tellTabsToForget()
 */
export function tellTabsToForget(): void {
  openChannel().postMessage(null)
}

/**
 * Listens for {@link tellTabsToForget} of another tab. The query provider calls it for each account.
 * @param forget - Takes the finished lines out of the memory of this tab.
 * @returns Stops listening.
 * @example const stop = onTabsForget(() => void queryClient.resetQueries())
 */
export function onTabsForget(forget: () => void): () => void {
  const open = openChannel()
  open.addEventListener('message', forget)
  return (): void => open.removeEventListener('message', forget)
}
