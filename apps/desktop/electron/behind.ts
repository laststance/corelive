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
 * @param dialogOwner - The window in which a dialog waits. The dialog has the focus then, and no window has it.
 * @example showBehind(settings, null)
 */
export function showBehind(
  window: BrowserWindow,
  dialogOwner: BrowserWindow | null,
): void {
  window.moveTop()
  // Another app is in front, and its window stayed there.
  if (!app.isActive()) return
  // CoreLive is in front, so the window is on top now. The one in use goes above it, with the keyboard it still has.
  const inUse = BrowserWindow.getFocusedWindow() ?? dialogOwner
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
 * - The app is the one in front, or macOS does not say which one is, and nothing was opened: `app-in-front`
 * @throws When no app opens this address.
 * @example await openBehind('https://corelive.app/exp') // => 'opened'
 */
export async function openBehind(
  address: string,
): Promise<'opened' | 'app-in-front'> {
  const opener = await app.getApplicationInfoForProtocol(address)
  const front = await readFrontApp().catch(() => '')
  // Safari has two paths, so only the last part is the same.
  if (front === '' || basename(opener.path) === basename(front))
    return 'app-in-front'
  await shell.openExternal(address, { activate: false })
  return 'opened'
}

/**
 * Reads the path of the app in front. Electron knows it only about CoreLive.
 *
 * `lsappinfo` would be shorter, but macOS 27 prints it in another form than macOS 26.
 * @returns An empty string when no app is in front.
 * @throws When macOS does not run the script.
 * @example await readFrontApp() // => '/Applications/Safari.app'
 */
async function readFrontApp(): Promise<string> {
  const { stdout } = await run('/usr/bin/osascript', [
    '-l',
    'JavaScript',
    '-e',
    'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.bundleURL.path.js',
  ])
  return stdout.trim()
}
