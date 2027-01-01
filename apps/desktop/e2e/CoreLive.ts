// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `mac`
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import {
  _electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from 'playwright-core'

/** How long CoreLive may take to quit, with everything that it still has to save. */
const QUIT_LIMIT_MS = 20_000

/** A running CoreLive, used the way a person uses it: keys, buttons, the menu, and what the windows show. */
export class CoreLive {
  /** The field of LiveEditor that a person writes in. */
  readonly note: Locator

  private constructor(
    private readonly electron: ElectronApplication,
    private readonly liveEditor: Page,
  ) {
    this.note = liveEditor.getByRole('textbox', { name: 'Write one thing' })
  }

  /**
   * Starts CoreLive, and waits for its first window.
   * @param program - The program of a hidden copy, see {@link makeHiddenCopy}.
   * @param home - The home folder. It holds the data of CoreLive between two starts, and its log.
   * @example const app = await CoreLive.open(program, home)
   */
  static async open(program: string, home: string): Promise<CoreLive> {
    const data = join(home, 'data')
    mkdirSync(data, { recursive: true })
    const electron = await _electron.launch({
      executablePath: program,
      args: [
        `--user-data-dir=${data}`,
        // The keychain of the Mac would ask the person at it.
        '--use-mock-keychain',
        // No name has an address, so nothing reaches the network.
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
      env: {
        PATH: '/usr/bin:/bin',
        LANG: 'en_US.UTF-8',
        HOME: home,
        CFFIXED_USER_HOME: home,
      },
    })
    const process = electron.process()
    const log = (words: Buffer): void =>
      appendFileSync(join(home, 'app.log'), words)
    process.stdout?.on('data', log)
    process.stderr?.on('data', log)
    try {
      return new CoreLive(electron, await electron.firstWindow())
    } catch (error) {
      process.kill('SIGKILL')
      throw error
    }
  }

  /** Types into the window, one key after the other.
   * @example await app.type('Water the plants')
   */
  async type(text: string): Promise<void> {
    await this.liveEditor.keyboard.type(text)
  }

  /** Presses a key in the window.
   * @example await app.press('Meta+Enter')
   */
  async press(key: string): Promise<void> {
    await this.liveEditor.keyboard.press(key)
  }

  /** Opens Details, and reads the lines under "Finished lines", the newest first.
   * @example await app.readFinishedLines() // => ['Water the plants']
   */
  async readFinishedLines(): Promise<string[]> {
    const details = this.liveEditor.getByRole('region', { name: 'Details' })
    if (!(await details.isVisible()))
      await this.liveEditor.getByRole('button', { name: 'Details' }).click()
    const lines = details
      .getByRole('region', { name: 'Finished lines' })
      .getByRole('listitem')
    return Promise.all(
      (await lines.all()).map(async (line) =>
        line.getByRole('paragraph').first().innerText(),
      ),
    )
  }

  /** Saves a picture of each open window.
   * @example await app.takePictures('failures/a-line-is-finished')
   */
  async takePictures(folder: string): Promise<void> {
    for (const [index, window] of this.electron.windows().entries())
      await window.screenshot({ path: join(folder, `window-${index + 1}.png`) })
  }

  /** Quits CoreLive after a test, and makes sure that nobody at this Mac saw it.
   * @throws When macOS showed it, or when it does not quit by itself.
   * @example await app.end()
   */
  async end(): Promise<void> {
    const process = this.electron.process()
    if (process.exitCode !== null || process.signalCode !== null) return
    const isOnScreen = await this.electron.evaluate(() =>
      globalThis.outside.isOnScreen(),
    )
    const type = execFileSync(
      '/usr/bin/lsappinfo',
      ['info', '-only', 'ApplicationType', String(process.pid)],
      { encoding: 'utf8' },
    )
    const limit = setTimeout(() => process.kill('SIGKILL'), QUIT_LIMIT_MS)
    await this.electron.close()
    clearTimeout(limit)
    if (process.signalCode === 'SIGKILL')
      throw new Error('CoreLive did not quit.')
    if (isOnScreen || !type.includes('"BackgroundOnly"'))
      throw new Error(`CoreLive was visible on this Mac. ${type}`)
  }
}

declare global {
  /** What `hidden.cjs` keeps in the main process. */
  var outside: {
    isOnScreen: () => boolean
  }
}
