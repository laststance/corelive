/**
 * What an AI agent opens appears behind the window in use, and never takes the keyboard.
 *
 * Somebody can be writing at that moment, in CoreLive or in another app. What macOS does with each call
 * was measured with real keys; the numbers stand in Issue #405.
 *
 * @module behind
 */
import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { promisify } from 'node:util'

import { app, BrowserWindow, shell } from 'electron'

const run = promisify(execFile)

/** What happened to a window that an agent asked for. `opening`: it appears when its page has loaded. */
export type WindowForAgent = 'opened' | 'opening' | 'already-open'

/**
 * Shows a hidden window right behind the one in use. WindowManager calls it for an agent.
 *
 * `showInactive()` would put it on top. `moveTop()` shows a hidden window too, and macOS keeps it behind
 * the front window of another app.
 *
 * @param window - A hidden window that does not float above other apps.
 * @param liveEditor - While a dialog waits in it, no window of CoreLive has the focus, but this one is in use.
 * @example showBehind(settings, liveEditor)
 */
export function showBehind(
  window: BrowserWindow,
  liveEditor: BrowserWindow | null,
): void {
  window.moveTop()
  // Another app is in front, and its window stayed there.
  if (!app.isActive()) return
  // CoreLive is in front, so the window is on top now. The one in use goes above it, with the keyboard it still has.
  const inUse = BrowserWindow.getFocusedWindow() ?? liveEditor
  if (inUse && inUse !== window && !inUse.isDestroyed() && inUse.isVisible())
    inUse.moveTop()
}

/**
 * Opens a page or a file in its app, behind the window in use. The tools for agents call it.
 *
 * An app that is in front itself would show the new page over the one that somebody writes in.
 *
 * @param address - An address such as `https://corelive.app/exp`, or a `file:` URL.
 * @returns
 * - The app opened it behind: `opened`
 * - The app is the one in front, and nothing was opened: `app-in-front`
 * @throws When no app opens this address.
 * @example await openBehind('https://corelive.app/exp') // => 'opened'
 */
export async function openBehind(
  address: string,
): Promise<'opened' | 'app-in-front'> {
  const [opener, front] = await Promise.all([
    app.getApplicationInfoForProtocol(address),
    // Without an answer the page still opens behind, which is right for every other app in front.
    readFrontApp().catch(() => ''),
  ])
  // Safari has two paths, so only the last part is the same.
  if (basename(opener.path) === basename(front)) return 'app-in-front'
  await shell.openExternal(address, { activate: false })
  return 'opened'
}

/** Reads the path of the app in front. Electron knows it only about CoreLive.
 * @example await readFrontApp() // => '/Applications/Safari.app'
 */
async function readFrontApp(): Promise<string> {
  const front = await run('/usr/bin/lsappinfo', ['front'])
  const { stdout } = await run('/usr/bin/lsappinfo', [
    'info',
    '-only',
    'bundlepath',
    front.stdout.trim(),
  ])
  return /"LSBundlePath"="(.+)"/.exec(stdout)?.[1] ?? ''
}
