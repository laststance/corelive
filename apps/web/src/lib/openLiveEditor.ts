/** Brings LiveEditor to the front with the caret in the note, and starts CoreLive first when it is closed.
 * It writes nothing. The app has it in `DeepLinkManager.handleCreateAction`. */
const OPEN_LIVE_EDITOR_URL = 'corelive://create'

/** Opens LiveEditor through a link that nobody sees. A visible link would also offer to open the address of the app
 * in a new tab, where a PC has no answer to it.
 * @example openLiveEditor()
 */
export function openLiveEditor(): void {
  const link = document.createElement('a')
  link.href = OPEN_LIVE_EDITOR_URL
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
}
