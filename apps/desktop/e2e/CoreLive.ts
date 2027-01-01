// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `mac`
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type {
  MenuItem,
  MessageBoxOptions,
  MessageBoxReturnValue,
  OpenDialogReturnValue,
  SaveDialogReturnValue,
} from 'electron'
import {
  _electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from 'playwright-core'
import { vi } from 'vitest'

/** How long CoreLive may take to quit, with everything that it still has to save. */
const QUIT_LIMIT_MS = 20_000
/** How long something may take to appear. */
const APPEAR_LIMIT_MS = 10_000

/** A running CoreLive, used the way a person uses it: keys, buttons, the menu bar, and what the windows show. */
export class CoreLive {
  /** The field of LiveEditor that a person writes in. */
  readonly note: Locator
  /** The line below the note, such as "Saved on this Mac". */
  readonly status: Locator
  /** The button with the name of the category whose note is open. */
  readonly category: Locator

  private constructor(
    private readonly electron: ElectronApplication,
    private readonly liveEditor: Page,
  ) {
    this.note = liveEditor.getByRole('textbox', { name: 'Write one thing' })
    this.status = liveEditor.getByRole('status', { name: 'Writing status' })
    this.category = liveEditor.getByRole('combobox', {
      name: /^Writing category: /,
    })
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

  /** Types into LiveEditor, one key after the other.
   * @example await app.type('Water the plants')
   */
  async type(text: string): Promise<void> {
    await this.liveEditor.keyboard.type(text)
  }

  /** Presses a key that LiveEditor answers itself.
   * @example await app.press('Meta+Enter')
   */
  async press(key: string): Promise<void> {
    await this.liveEditor.keyboard.press(key)
  }

  /** Writes a word with an input method, as for Japanese: letters that change, then the word.
   * @param letters - What stands in the note after each key, before the word is chosen.
   * @example await app.compose(['に', 'にほん', '日本'], '日本')
   */
  async compose(letters: string[], word: string): Promise<void> {
    const input = await this.liveEditor.context().newCDPSession(this.liveEditor)
    for (const text of letters) {
      // The input method takes the key, and the window only learns that there was one.
      await input.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        windowsVirtualKeyCode: 229,
      })
      await input.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    }
    await input.send('Input.insertText', { text: word })
    await input.detach()
  }

  /** Presses a key that the menu bar answers, such as ⌘S. macOS gives it to the item that shows it.
   * @example await app.pressMenuKey('⌘S')
   */
  async pressMenuKey(key: string): Promise<void> {
    await this.chooseItem({ shortcut: key })
  }

  /** Chooses an item of the menu bar with the pointer.
   * @example await app.chooseMenu('File', 'Save to File')
   */
  async chooseMenu(menu: string, label: string): Promise<void> {
    await this.chooseItem({ menu, label })
  }

  private async chooseItem(
    wanted: { shortcut: string } | { menu: string; label: string },
  ): Promise<void> {
    // The menu bar is ready a moment after the window.
    await vi.waitFor(
      async () =>
        this.electron.evaluate((_, wanted) => {
          const found = globalThis.outside
            .listMenu()
            .find((entry) =>
              'shortcut' in wanted
                ? entry.shortcut === wanted.shortcut
                : entry.menu === wanted.menu && entry.label === wanted.label,
            )
          if (!found) throw new Error(`No menu item ${JSON.stringify(wanted)}`)
          // After the answer, because Quit ends the connection.
          setImmediate(() => globalThis.outside.choose(found.item))
        }, wanted),
      APPEAR_LIMIT_MS,
    )
  }

  /** Waits for a dialog of macOS, and reads it.
   * @example await app.readDialog() // => { message: '“list.txt” was changed by another app.', … }
   */
  async readDialog(): Promise<MessageBoxOptions> {
    return vi.waitFor(
      async () =>
        this.electron.evaluate(() => {
          const [dialog] = globalThis.outside.dialogs
          if (!dialog) throw new Error('No dialog is open.')
          return dialog.options
        }),
      APPEAR_LIMIT_MS,
    )
  }

  /** Presses a button of the open dialog.
   * @example await app.answerDialog('Load the File')
   */
  async answerDialog(button: string): Promise<void> {
    const { buttons = [] } = await this.readDialog()
    if (!buttons.includes(button))
      throw new Error(`The dialog has no button “${button}”.`)
    await this.electron.evaluate(
      (_, response) =>
        globalThis.outside.dialogs
          .shift()
          ?.answer({ response, checkboxChecked: false }),
      buttons.indexOf(button),
    )
  }

  /** Chooses a file in the open dialog for files.
   * @example await app.chooseFile('/Users/me/list.txt')
   */
  async chooseFile(path: string): Promise<void> {
    await this.readDialog()
    await this.electron.evaluate(
      (_, path) =>
        globalThis.outside.dialogs
          .shift()
          ?.answer({ canceled: false, filePath: path, filePaths: [path] }),
      path,
    )
  }

  /** Opens Details, and reads the lines under "Finished lines", the newest first.
   * @example await app.readFinishedLines() // => [{ words: 'Water the plants', category: 'General' }]
   */
  async readFinishedLines(): Promise<{ words: string; category: string }[]> {
    const rows = await (await this.openFinishedLines()).all()
    return Promise.all(
      rows.map(async (row) => {
        const [words = '', place = ''] = await row
          .getByRole('paragraph')
          .allInnerTexts()
        // The place is a time and a category, such as `14:05 · General`.
        return { words, category: place.replace(/^.* · /, '') }
      }),
    )
  }

  /** Presses Undo beside a finished line in Details, and goes back to the note.
   * @example await app.takeBackInDetails('Water the plants')
   */
  async takeBackInDetails(words: string): Promise<void> {
    const rows = await this.openFinishedLines()
    await rows
      .filter({ hasText: words })
      .getByRole('button', { name: 'Undo' })
      .click()
    await this.closeDetails()
  }

  /** Goes from Details back to the note.
   * @example await app.closeDetails()
   */
  async closeDetails(): Promise<void> {
    await this.liveEditor.getByRole('button', { name: 'Back to note' }).click()
  }

  private async openFinishedLines(): Promise<Locator> {
    const details = this.liveEditor.getByRole('region', { name: 'Details' })
    if (!(await details.isVisible()))
      await this.liveEditor.getByRole('button', { name: 'Details' }).click()
    const list = details.getByRole('region', { name: 'Finished lines' })
    await list.waitFor()
    return list.getByRole('listitem')
  }

  /** Waits for the window Settings, after something has opened it.
   * @example const settings = await app.findSettings()
   */
  async findSettings(): Promise<Page> {
    return vi.waitFor(() => {
      const settings = this.electron
        .windows()
        .find((window) => window.url().endsWith('/settings.html'))
      if (!settings) throw new Error('Settings did not open.')
      return settings
    }, APPEAR_LIMIT_MS)
  }

  /** Waits until CoreLive has ended by itself, after Quit.
   * @example await app.pressMenuKey('⌘Q'); await app.hasQuit()
   */
  async hasQuit(): Promise<void> {
    const process = this.electron.process()
    if (process.exitCode === null) await once(process, 'exit')
  }

  /** Ends the process without a warning, as a crash or an empty battery does.
   * @example await app.kill()
   */
  async kill(): Promise<void> {
    const process = this.electron.process()
    process.kill('SIGKILL')
    await once(process, 'exit')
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
    dialogs: {
      options: MessageBoxOptions
      answer: (
        answer:
          | MessageBoxReturnValue
          | (OpenDialogReturnValue & SaveDialogReturnValue),
      ) => void
    }[]
    isOnScreen: () => boolean
    listMenu: () => {
      menu: string
      label: string
      shortcut: string
      item: MenuItem
    }[]
    choose: (item: MenuItem) => void
  }
}
