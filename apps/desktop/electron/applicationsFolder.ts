/**
 * Knows whether CoreLive runs from the Applications folder, and moves it there.
 *
 * A new person opens CoreLive in the window of the DMG or in Downloads and writes at once. macOS
 * runs the app from a read-only place then: it cannot update, and it is gone with the DMG. After the
 * first finished line, LiveEditor offers the move with the sentence that {@link AppPlace} carries.
 *
 * @module applicationsFolder
 */
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import type { AppPlace } from '@corelive/desktop-contract/app-place'
import { app, dialog, shell } from 'electron'
import { z } from 'zod'

import type { ConfigManager } from './ConfigManager'
import { typedHandle } from './ipc/typedHandle'
import { typedSend } from './ipc/typedSend'
import { log } from './logger'
import { MCP_BACKGROUND_SWITCH } from './mcp/protocol'
import { compareVersions } from './utils/compareVersions'
import type { WindowManager } from './WindowManager'

const run = promisify(execFile)

const BUNDLE_NAME = 'CoreLive.app'
const BUNDLE_ID = 'com.corelive.app'
/** config.json carries one sentence from the CoreLive that quits to the one that starts. */
const NOTICE_PATH = 'applicationsNotice'
const MOVED = 'CoreLive is in your Applications folder now'

/** Puts the finished copy in its place for a person who may not change the folder; macOS asks for a password.
 * `app.moveToApplicationsFolder` is no way here: with a password, Electron 45 on macOS 26 deletes
 * the app that is there and then fails to copy.
 */
const PLACE_AS_ADMINISTRATOR = `on run {copy, destination}
  do shell script "/bin/rm -rf " & quoted form of destination & " && /bin/mv " & quoted form of copy & " " & quoted form of destination with prompt "CoreLive wants to move to the Applications folder." with administrator privileges
end run`

/** What a second start tells the running CoreLive through `app.requestSingleInstanceLock`. */
const OpenedCopySchema = z.object({
  bundle: z.string().endsWith('.app'),
  version: z.string(),
  isInApplications: z.boolean(),
})
export type OpenedCopy = z.infer<typeof OpenedCopySchema>

/** Describes this start for {@link OpenedCopySchema}; `main.ts` sends it with the lock request.
 * @example app.requestSingleInstanceLock(describeThisCopy(bundle))
 */
export function describeThisCopy(bundle: string): OpenedCopy {
  return {
    bundle,
    version: app.getVersion(),
    isInApplications: app.isPackaged && app.isInApplicationsFolder(),
  }
}

/** Reads which app a bundle is, from the Info.plist that electron-builder writes as XML.
 * @returns
 * - An app with a readable Info.plist: its id and version, each empty when it has none
 * - No app, or the rest of a copy that broke off: null
 * @example await readBundle('/Applications/CoreLive.app') // => { id: 'com.corelive.app', version: '0.33.0' }
 */
async function readBundle(
  bundle: string,
): Promise<{ id: string; version: string } | null> {
  const plist = await readFile(
    join(bundle, 'Contents/Info.plist'),
    'utf8',
  ).catch(() => null)
  if (plist === null) return null
  const value = (key: string): string =>
    plist.match(
      new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`),
    )?.[1] ?? ''
  return {
    id: value('CFBundleIdentifier'),
    version: value('CFBundleShortVersionString'),
  }
}

/** Opens an app as soon as this process is gone, because only one CoreLive runs at a time.
 * `-n` opens it also when a start that found this process still running is just on its way out.
 * @example openAfterQuit('/Applications/CoreLive.app')
 */
function openAfterQuit(bundle: string): void {
  spawn(
    '/bin/sh',
    [
      '-c',
      'while /bin/kill -0 "$0" 2>/dev/null; do /bin/sleep 0.1; done; /usr/bin/open -n "$1"',
      String(process.pid),
      bundle,
    ],
    { detached: true, stdio: 'ignore' },
  ).unref()
}

/** Tells whether this person may use a path in a way, such as changing a folder.
 * @example await mayUse('/Applications', constants.W_OK)
 */
async function mayUse(path: string, mode: number): Promise<boolean> {
  return access(path, mode).then(
    () => true,
    () => false,
  )
}

/** What {@link createApplicationsFolder} needs from the running app. */
interface ApplicationsFolderOptions {
  /** The running app, for example `/Volumes/CoreLive 0.34.0/CoreLive.app`. */
  bundle: string
  /** Started with its own data folder, as test builds are; it must not replace the real app. */
  hasOwnDataFolder: boolean
  config: Pick<ConfigManager, 'get' | 'set'>
  windows: Pick<WindowManager, 'getLiveEditorWindow' | 'getSettingsWindow'>
  /** Puts everything typed so far on the disk, and lets the writer go on; false when it could not. */
  saveWriting: () => Promise<boolean>
  /** Saves and closes the notes for good; false when CoreLive has to stay open. */
  prepareQuit: () => Promise<boolean>
  /** The folder of the move, `/Applications` except in tests. */
  applications?: string
}

/**
 * Creates the one owner of the place of the app. `main.ts` calls it once at startup.
 * @param options - The running app and what it can do.
 * @returns
 * - `place`: where the app runs, for LiveEditor, Settings and the agents
 * - `offerMove`: asks in a dialog when the app cannot do something from here, such as an update;
 *   false when it is in the Applications folder and nothing was asked
 * - `opened`: handles a second start of CoreLive, with the data of {@link describeThisCopy}
 * @example
 * const folder = createApplicationsFolder({ bundle, hasOwnDataFolder: false, config, windows, saveWriting, prepareQuit })
 * if (folder.offerMove()) return
 */
export function createApplicationsFolder({
  bundle,
  hasOwnDataFolder,
  config,
  windows,
  saveWriting,
  prepareQuit,
  applications = '/Applications',
}: ApplicationsFolderOptions) {
  const destination = join(applications, BUNDLE_NAME)
  const { version, isInApplications } = describeThisCopy(bundle)
  const needsMove = app.isPackaged && !isInApplications && !hasOwnDataFolder

  /** The sentence of the last start is for this one only. */
  const saved = config.get(NOTICE_PATH, null)
  const notice = typeof saved === 'string' ? saved : null
  if (saved !== null) config.set(NOTICE_PATH, null)
  let current: AppPlace = {
    needsMove,
    isMoving: false,
    message: needsMove
      ? 'CoreLive is not in your Applications folder yet.'
      : notice,
  }
  const show = (message: string, isMoving = false): void => {
    current = { needsMove, isMoving, message }
    for (const window of [
      windows.getLiveEditorWindow(),
      windows.getSettingsWindow(),
    ])
      if (window && !window.isDestroyed())
        typedSend(window.webContents, 'app-place-changed', current)
  }
  if (needsMove)
    void readBundle(destination).then((installed) => {
      if (installed?.id === BUNDLE_ID && !current.isMoving)
        show('This is not the CoreLive in your Applications folder.')
    })

  const stayUnsaved = (): boolean => {
    show('Your writing is not saved yet, so CoreLive stays where it is.')
    return false
  }

  /** Quits for the CoreLive in another place, which then says why it opened. */
  const leaveTo = async (other: string, reason: string): Promise<boolean> => {
    if (!(await prepareQuit().catch(() => false))) return stayUnsaved()
    config.set(NOTICE_PATH, reason)
    openAfterQuit(other)
    app.quit()
    return true
  }

  /** Puts a copy of this app in the folder, under its real name also when it is `CoreLive 2.app`.
   * The old app goes only when the copy is whole, so a full disk or a refused password changes nothing.
   * @throws When macOS does not let it, or the person refuses the password.
   */
  const install = async (): Promise<void> => {
    // macOS empties this folder by itself, should CoreLive end in the middle.
    const copy = join(app.getPath('temp'), `CoreLive-${randomUUID()}.app`)
    try {
      await run('/usr/bin/ditto', ['--noqtn', bundle, copy])
      const isTaken = await mayUse(destination, constants.F_OK)
      const isAllowed =
        (await mayUse(applications, constants.W_OK)) &&
        (!isTaken || (await mayUse(destination, constants.W_OK)))
      if (!isAllowed) {
        const script = ['-e', PLACE_AS_ADMINISTRATOR, copy, destination]
        await run('/usr/bin/osascript', script)
        return
      }
      if (isTaken) await shell.trashItem(destination)
      await rename(copy, destination)
    } finally {
      // `rm` of Node.js stops at app.asar, which Electron shows as a folder.
      await run('/bin/rm', ['-rf', copy])
    }
  }

  /** @returns Whether this CoreLive quits now, for the one in the Applications folder. */
  const move = async (): Promise<boolean> => {
    if (!needsMove || current.isMoving) return false
    show('Moving CoreLive to your Applications folder…', true)
    try {
      if (!(await saveWriting())) return stayUnsaved()
      const installed = await readBundle(destination)
      if (installed && installed.id !== BUNDLE_ID)
        throw new Error(`Another app has the name ${BUNDLE_NAME}`)
      const difference = compareVersions(installed?.version ?? version, version)
      if (difference > 0)
        return await leaveTo(
          destination,
          'Your Applications folder has a newer CoreLive, so that one opened.',
        )
      const moved =
        difference < 0
          ? `${MOVED}, in place of version ${installed?.version}.`
          : `${MOVED}.`
      await install()
      // The quit saves again. When it cannot, this CoreLive stays open with the writing.
      return await leaveTo(destination, moved)
    } catch (error) {
      log.error(
        'Could not move CoreLive to the Applications folder:',
        error instanceof Error ? error.message : String(error),
      )
      show(
        'CoreLive could not be moved. Drag it from the Finder to Applications.',
      )
      return false
    }
  }

  const ask = async (): Promise<void> => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: current.message ?? '',
      detail: 'CoreLive can update itself only there.',
      buttons: ['Move to Applications', 'Not Now'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response !== 0 || (await move())) return
    // LiveEditor shows the reason too, but it may be hidden.
    await dialog.showMessageBox({
      type: 'warning',
      message: current.message ?? '',
      buttons: ['OK'],
    })
  }

  typedHandle('app-place', () => current)
  typedHandle('app-move', async () => {
    await move()
  })

  return {
    place: (): AppPlace => current,
    offerMove: (): boolean => {
      if (needsMove) void ask()
      return needsMove
    },
    opened: async (commandLine: string[], data: unknown): Promise<void> => {
      // The helper of an agent only wakes the running app.
      if (commandLine.includes(MCP_BACKGROUND_SWITCH) || current.isMoving)
        return
      const other = OpenedCopySchema.safeParse(data)
      // An older CoreLive sends nothing.
      if (!other.success) return
      if (needsMove && other.data.isInApplications)
        // Someone dragged the app to Applications and opens it there while the first one still runs.
        await leaveTo(other.data.bundle, `${MOVED}.`)
      else if (isInApplications && !other.data.isInApplications)
        show(
          compareVersions(other.data.version, version) > 0
            ? `CoreLive was already open. Quit it, then open version ${other.data.version}.`
            : 'CoreLive was already open.',
        )
    },
  }
}
