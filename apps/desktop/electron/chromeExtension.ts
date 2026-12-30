/**
 * Connects the CoreLive extension for Chrome with this Mac.
 *
 * Chrome starts a local helper only when a small file names it. The switch in Settings writes and
 * deletes that file, and `main.ts` repairs it at startup when the app has moved.
 *
 * @module chromeExtension
 */
import { randomUUID } from 'node:crypto'
import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { z } from 'zod'

import { log } from './logger'
import { CHROME_EXTENSION_ORIGIN } from './mcp/protocol'

/** The name the extension asks Chrome for. */
const HOST_NAME = 'com.corelive.app'

const HostFileSchema = z.object({ path: z.string() })

/** What {@link createChromeExtension} needs from the running app. */
interface ChromeExtensionOptions {
  /** `Contents/Resources` of the running app, which holds the extension's files. */
  resources: string
  /** The user's home folder, where Chrome looks for helpers. */
  home: string
  /** False in a development run, which has no helper Chrome could start. */
  isPackaged: boolean
  /** Started with its own data folder, as test builds are; Chrome then keeps the installed app. */
  hasOwnDataFolder?: boolean
  /** Shows a folder in Finder. */
  reveal: (folder: string) => void
}

/**
 * Creates the switch between Chrome and this app. `main.ts` calls it once and connects it to Settings.
 * @param options - Paths and abilities of the running app.
 * @returns
 * - `isOn`: whether Chrome's file for CoreLive exists
 * - `set`: writes or deletes that file; false when it could not
 * - `repair`: writes the file again when it names a helper elsewhere, after the app was moved
 * - `showFolder`: shows the extension's files in Finder; false in a development run
 * @example
 * const chrome = createChromeExtension({ resources: process.resourcesPath, home: homedir(), isPackaged: true, reveal })
 * await chrome.set(true)
 */
export function createChromeExtension({
  resources,
  home,
  isPackaged,
  hasOwnDataFolder = false,
  reveal,
}: ChromeExtensionOptions) {
  const helper = join(dirname(resources), 'Helpers/corelive-mcp')
  const file = join(
    home,
    'Library/Application Support/Google/Chrome/NativeMessagingHosts',
    `${HOST_NAME}.json`,
  )

  const write = async (): Promise<void> => {
    await mkdir(dirname(file), { recursive: true })
    const host = {
      name: HOST_NAME,
      description: 'CoreLive for Mac',
      path: helper,
      type: 'stdio',
      allowed_origins: [CHROME_EXTENSION_ORIGIN],
    }
    // Chrome may read at any moment, so it finds the old file or the new one, never half of one.
    const draft = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(draft, `${JSON.stringify(host, null, 2)}\n`)
      await rename(draft, file)
    } finally {
      await rm(draft, { force: true })
    }
  }

  let last: Promise<unknown> = Promise.resolve()
  /** Runs changes one after another, so a repair at startup cannot bring back what was just turned off. */
  const inOrder = async <Result>(
    change: () => Promise<Result>,
  ): Promise<Result> => {
    const next = last.then(change)
    last = next.catch(() => undefined)
    return next
  }

  return {
    isOn: async (): Promise<boolean> =>
      access(file).then(
        () => true,
        () => false,
      ),
    set: async (enabled: boolean): Promise<boolean> => {
      if (!isPackaged) return false
      try {
        await inOrder(async () =>
          enabled ? write() : rm(file, { force: true }),
        )
        return true
      } catch (error) {
        log.error('Could not change the connection with Chrome:', error)
        return false
      }
    },
    repair: async (): Promise<void> => {
      if (!isPackaged || hasOwnDataFolder) return
      await inOrder(async () => {
        const saved = await readFile(file, 'utf8').catch(() => null)
        // Turned off, so there is nothing to repair.
        if (saved === null) return
        try {
          if (HostFileSchema.parse(JSON.parse(saved)).path === helper) return
        } catch {
          // An unreadable file is written again like one with an old path.
        }
        await write()
      }).catch((error: unknown) =>
        log.error('Could not repair the connection with Chrome:', error),
      )
    },
    showFolder: (): boolean => {
      if (isPackaged) reveal(join(resources, 'chrome-extension'))
      return isPackaged
    },
  }
}
