// fallow-ignore-file unused-class-member -- the tests reach the methods through the fixture `mac`
import { execFileSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type {
  MenuItem,
  MessageBoxOptions,
  MessageBoxReturnValue,
  OpenDialogReturnValue,
  Rectangle,
} from 'electron'
import {
  _electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from 'playwright-core'

/** How long CoreLive may take to quit, with everything that it still has to save. */
const QUIT_LIMIT_MS = 20_000
/** How long something may take to appear. */
const APPEAR_LIMIT_MS = 10_000

/** Asks again until there is an answer. The script for the data of older versions runs without Vitest.
 * @throws What the last question threw, after {@link APPEAR_LIMIT_MS}.
 * @example const settings = await waitFor(async () => findWindow('settings.html'))
 */
export async function waitFor<Answer>(
  ask: () => Promise<Answer>,
): Promise<Answer> {
  const limit = Date.now() + APPEAR_LIMIT_MS
  for (;;)
    try {
      return await ask()
    } catch (error) {
      if (Date.now() > limit) throw error
      await delay(50)
    }
}

/** Describes the files with the notes, so that two answers differ when one file changed.
 * @example listFiles(data) === listFiles(data) // => true while nothing is saved
 */
function listFiles(data: string): string {
  const folder = join(data, 'offline')
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => {
      const file = statSync(join(folder, name), { throwIfNoEntry: false })
      return `${name} ${file?.ino} ${file?.size} ${file?.mtimeMs}`
    })
    .join()
}

/** Addresses of the server for the E2E tests of the website, see `apps/web/e2e/server`. */
export interface Network {
  /** Stands for `https://corelive.app`. */
  website: string
  /** Stands for every other host. */
  internet: string
  /** Where this Mac is, such as `Asia/Tokyo`. */
  timeZone: string
  connection: 'on' | 'off'
}

/** A running CoreLive, used the way a person uses it: keys, buttons, the menu bar, and what the windows show. */
export class CoreLive {
  /** The field of LiveEditor that a person writes in. */
  readonly note: Locator
  /** The line below the note, such as "Saved on this Mac". */
  readonly status: Locator
  /** The button with the name of the category whose note is open. */
  readonly category: Locator
  /** Playwright forgets it once the app has closed. */
  private readonly process: ChildProcess
  /** The test has ended it on purpose. */
  private hasEnded = false

  private constructor(
    private readonly electron: ElectronApplication,
    private readonly liveEditor: Page,
    private readonly data: string,
    /** The helper in the app that AI agents start. */
    private readonly helper: string,
  ) {
    this.process = electron.process()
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
   * @param network - What the Mac reaches. Without it, no name has an address.
   * @example const app = await CoreLive.open(program, home)
   */
  static async open(
    program: string,
    home: string,
    network?: Network,
  ): Promise<CoreLive> {
    const data = join(home, 'data')
    mkdirSync(data, { recursive: true })
    const electron = await _electron.launch({
      executablePath: program,
      args: [
        `--user-data-dir=${data}`,
        // The keychain of the Mac would ask the person at it.
        '--use-mock-keychain',
        // The person at this Mac hears nothing.
        '--mute-audio',
        // No name has an address, so nothing reaches the network.
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
      env: {
        PATH: '/usr/bin:/bin',
        LANG: 'en_US.UTF-8',
        HOME: home,
        // macOS asks this one for the home folder.
        CFFIXED_USER_HOME: home,
        ...(network && {
          E2E_WEBSITE: network.website,
          E2E_INTERNET: network.internet,
          E2E_CONNECTION: network.connection,
          TZ: network.timeZone,
        }),
      },
    })
    const process = electron.process()
    try {
      const liveEditor = await waitFor(async () => {
        // A connected CoreLive also has a window that nobody sees, for the session.
        const window = electron
          .windows()
          .find((window) => window.url().endsWith('/index.html'))
        if (!window) throw new Error('LiveEditor did not open.')
        return window
      })
      return new CoreLive(
        electron,
        liveEditor,
        data,
        join(dirname(program), 'CoreLive.app/Contents/Helpers/corelive-mcp'),
      )
    } catch (error) {
      process.kill('SIGKILL')
      throw error
    }
  }

  /** Waits until the app has shown LiveEditor, and puts the caret in the note.
   * @example await app.startWriting()
   */
  async startWriting(): Promise<void> {
    await this.isShown(this.liveEditor)
    await this.note.click()
  }

  /** Waits until the app shows a window. Playwright also reads and clicks in one that nobody could see.
   * @example await this.isShown(settings)
   */
  private async isShown(page: Page): Promise<void> {
    const window = await this.electron.browserWindow(page)
    await waitFor(async () => {
      if (!(await window.evaluate((shown) => shown.isVisible())))
        throw new Error(`CoreLive does not show ${page.url()}.`)
    })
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

  /**
   * Clicks, or presses Return, and types on without looking whether CoreLive is ready, as a person does.
   *
   * Playwright waits for the page after each key, so a page that is busy would get the letters later than a person
   * sends them. These keys come from the main process, each at its time.
   * @param at - What is clicked, or null for Return where the focus is.
   * @param letters - What is typed. `\n` is Return, `\b` is Backspace, `\u001B` is Escape, and `←` and `→` move the caret.
   * @param milliseconds - How long after the press the first letter comes.
   * @param between - How long each letter after that waits for the one before.
   * @example await app.pressAndType(app.findCategory('Work'), 'Pay the rent', 20)
   */
  async pressAndType(
    at: Locator | null,
    letters: string,
    milliseconds: number,
    between = 0,
  ): Promise<void> {
    await at?.scrollIntoViewIfNeeded()
    const box = at && (await at.boundingBox())
    const place = box && {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
    }
    const window = await this.electron.browserWindow(this.liveEditor)
    await window.evaluate(
      async ({ webContents }, { place, letters, milliseconds, between }) => {
        const pressKey = (letter: string): void => {
          const named = new Map([
            [' ', 'Space'],
            ['\n', 'Return'],
            ['\b', 'Backspace'],
            ['\u001B', 'Escape'],
            ['←', 'Left'],
            ['→', 'Right'],
          ])
          const keyCode = named.get(letter) ?? letter
          webContents.sendInputEvent({ type: 'keyDown', keyCode })
          if (/^(?:.|Space|Return)$/.test(keyCode))
            webContents.sendInputEvent({ type: 'char', keyCode })
          webContents.sendInputEvent({ type: 'keyUp', keyCode })
        }
        if (place)
          for (const type of ['mouseDown', 'mouseUp'] as const)
            webContents.sendInputEvent({
              type,
              ...place,
              button: 'left',
              clickCount: 1,
            })
        else pressKey('\n')
        await new Promise((done) => setTimeout(done, milliseconds))
        for (const letter of letters) {
          pressKey(letter)
          if (between) await new Promise((done) => setTimeout(done, between))
        }
      },
      { place, letters, milliseconds, between },
    )
  }

  /** Holds the button of the mouse down on something.
   * @returns Lets the button go, there or on something else.
   * @example const letGo = await app.holdMouse(await app.findCategory('Work')); await letGo()
   */
  async holdMouse(
    at: Locator,
  ): Promise<(elsewhere?: Locator) => Promise<void>> {
    const { mouse } = this.liveEditor
    await at.hover()
    await mouse.down()
    return async (elsewhere): Promise<void> => {
      await elsewhere?.hover({ force: true })
      await mouse.up()
    }
  }

  /** Reads the name of what has the keyboard in LiveEditor.
   * @example await app.readFocus() // => 'Write one thing'
   */
  async readFocus(): Promise<string | null> {
    return this.liveEditor.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? null,
    )
  }

  /** Reads the text of the field that has the keyboard, or null when no field for text has it.
   * @example await app.readText() // => 'Work', while that stands in the name of a new category
   */
  async readText(): Promise<string | null> {
    return this.liveEditor.evaluate(() => {
      const field = document.activeElement
      return field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement
        ? field.value
        : null
    })
  }

  /** Opens the menu of the categories, and finds one in it.
   * @example await app.pressAndType(await app.findCategory('Work'), 'Pay the rent', 20)
   */
  async findCategory(name: string): Promise<Locator> {
    const search = this.liveEditor.getByRole('combobox', {
      name: 'Search categories',
    })
    // The menu of the choice before can still fade out.
    await search.waitFor({ state: 'detached' })
    await this.category.click()
    await search.fill(name)
    const option = this.liveEditor.getByRole('option', { name, exact: true })
    await option.and(this.liveEditor.locator('[aria-selected=true]')).waitFor()
    return option
  }

  /** Writes a word with an input method, as for Japanese: letters that change, then the word.
   * @param letters - What stands in the note after each key, before the word is chosen.
   * @param word - The word that is chosen, or null when it stays open.
   * @example await app.compose(['に', 'にほん', '日本'], '日本')
   */
  async compose(letters: string[], word: string | null): Promise<void> {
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
    if (word !== null) await input.send('Input.insertText', { text: word })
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
    await waitFor(async () =>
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
    )
  }

  /** Lets an AI agent on this Mac use one tool, and reads what CoreLive answers it.
   * @example await app.askAgent('open_settings') // => { status: 'opening', place: 'behind', … }
   */
  async askAgent(
    tool: string,
    input: Record<string, unknown> = {},
  ): Promise<unknown> {
    const agent = new Client({ name: 'e2e', version: '1' })
    await agent.connect(
      new StdioClientTransport({
        command: this.helper,
        args: [`--user-data-dir=${this.data}`],
        stderr: 'ignore',
      }),
    )
    try {
      return (await agent.callTool({ name: tool, arguments: input }))
        .structuredContent
    } finally {
      await agent.close()
    }
  }

  /** Reads the titles of the windows that CoreLive shows, and of the one that has the keyboard.
   * @example await app.readWindows() // => { open: ['CoreLive — Settings'], inUse: 'CoreLive — Settings' }
   */
  async readWindows(): Promise<{ open: string[]; inUse: string | undefined }> {
    return this.electron.evaluate(({ BrowserWindow }) => ({
      open: BrowserWindow.getAllWindows()
        .filter((window) => window.isVisible())
        .map((window) => window.getTitle())
        .sort(),
      inUse: BrowserWindow.getFocusedWindow()?.getTitle(),
    }))
  }

  /** Waits for a question or a message of macOS, and reads it.
   * @example await app.readDialog() // => { message: '“list.txt” was changed by another app.', … }
   */
  async readDialog(): Promise<MessageBoxOptions> {
    return this.findDialog('message')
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

  /** Chooses a file in the dialog that opens one.
   * @example await app.chooseFile('/Users/me/list.txt')
   */
  async chooseFile(path: string): Promise<void> {
    await this.findDialog('open')
    await this.electron.evaluate(
      (_, path) =>
        globalThis.outside.dialogs
          .shift()
          ?.answer({ canceled: false, filePaths: [path] }),
      path,
    )
  }

  private async findDialog(
    kind: 'message' | 'open',
  ): Promise<MessageBoxOptions> {
    return waitFor(async () =>
      this.electron.evaluate((_, kind) => {
        const [dialog] = globalThis.outside.dialogs
        if (dialog?.kind !== kind)
          throw new Error(
            `The open dialog is ${dialog ? JSON.stringify(dialog) : 'none'}.`,
          )
        return dialog.options
      }, kind),
    )
  }

  /** Opens Details, and reads the lines under "Finished lines", the newest first.
   * @example await app.readFinishedLines() // => [{ words: 'Water the plants', category: 'General' }]
   */
  async readFinishedLines(): Promise<{ words: string; category: string }[]> {
    const rows = await (await this.findInDetails('Finished lines')).all()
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

  /** Opens Details, and reads the writing under "Recovery copies", each with its category and its buttons.
   * @example await app.readRecoveryCopies()
   */
  async readRecoveryCopies(): Promise<string[]> {
    return (await this.findInDetails('Recovery copies')).allInnerTexts()
  }

  /** Presses Undo beside a finished line in Details, the newest one with these words, and goes back to the note.
   * @example await app.takeBackInDetails('Water the plants')
   */
  async takeBackInDetails(words: string): Promise<void> {
    await (
      await this.findInDetails('Finished lines')
    )
      .filter({ hasText: words })
      .first()
      .getByRole('button', { name: 'Undo' })
      .click()
    await this.closeDetails()
  }

  /** Presses Undo beside a finished line in Details or in Your year, and stays there.
   * @returns The button that leads to the note of the line.
   * @example const openNote = await app.openAgain('Water the plants', 'Details')
   */
  async openAgain(
    words: string,
    view: 'Details' | 'Your year',
  ): Promise<Locator> {
    if (view === 'Your year') await this.readYear()
    else await this.openDetails()
    const line = this.liveEditor
      .getByRole('region', { name: view })
      .getByRole('listitem')
      .filter({ hasText: words })
    await line.getByRole('button', { name: 'Undo' }).click()
    const openNote = line.getByRole('button', { name: 'Open note' })
    await openNote.and(this.liveEditor.locator(':enabled')).waitFor()
    return openNote
  }

  /** Tells whether LiveEditor shows the year in place of the note.
   * @example await app.isYearOpen() // => false
   */
  async isYearOpen(): Promise<boolean> {
    return this.liveEditor
      .getByRole('region', { name: 'Your year' })
      .isVisible()
  }

  /** Moves a finished line to another category in Details, and goes back to the note.
   * @example await app.moveInDetails('Send the invoice', 'Work')
   */
  async moveInDetails(words: string, category: string): Promise<void> {
    await (
      await this.findInDetails('Finished lines')
    )
      .filter({ hasText: words })
      .getByRole('button', { name: 'Change category' })
      .click()
    const place = this.liveEditor.getByRole('option', {
      name: category,
      exact: true,
    })
    await place.click()
    await place.waitFor({ state: 'hidden' })
    await this.closeDetails()
  }

  /** Waits until this Mac has put a finished line away. Until then the line goes along with its note.
   * No window shows that, so it is read from the file. CoreLive does it with a sync, when the line is 5 seconds old.
   * @example await app.putsAway('Water the plants')
   */
  async putsAway(words: string): Promise<void> {
    const file = join(this.data, 'offline/workspaces/device.json')
    const isPutAway = (): boolean => {
      const { payload } = JSON.parse(readFileSync(file, 'utf8')) as {
        payload: string
      }
      const { retiredCompletions } = JSON.parse(payload) as {
        retiredCompletions: Record<string, { title?: string }>
      }
      return Object.values(retiredCompletions).some(
        ({ title }) => title === words,
      )
    }
    const limit = Date.now() + 3 * APPEAR_LIMIT_MS
    while (!isPutAway()) {
      if (Date.now() > limit)
        throw new Error(`The Mac has not put "${words}" away.`)
      await this.comeBack()
    }
  }

  /** Gives the writing of a deleted category another place in Details, and goes back to the note.
   * @example await app.moveWriting('Kitchen')
   */
  async moveWriting(destination: string): Promise<void> {
    await this.openDetails()
    await this.liveEditor
      .getByRole('region', { name: 'Deleted categories with writing' })
      .getByRole('button', { name: 'Move writing' })
      .click()
    const question = this.liveEditor.getByRole('dialog', {
      name: 'Move writing',
    })
    await question.getByRole('combobox').selectOption(destination)
    await question.getByRole('button', { name: 'Move writing' }).click()
    await question.waitFor({ state: 'hidden' })
    await this.closeDetails()
  }

  /** Opens the two versions of the one line in Details that needs a decision.
   * @example await (await app.compareVersions()).innerText()
   */
  async compareVersions(): Promise<Locator> {
    await (
      await this.findInDetails('1 line needs your decision')
    )
      .getByRole('button', { name: 'Compare versions' })
      .click()
    return this.liveEditor.getByRole('dialog', { name: 'Compare versions' })
  }

  /** Opens Your Year, and reads the days with finished lines, the oldest first.
   * @example await app.readYear() // => ['December 31, 2026, 1 finished line']
   */
  async readYear(): Promise<(string | null)[]> {
    const year = this.liveEditor.getByRole('region', { name: 'Your year' })
    // The menu item also closes it.
    if (!(await year.isVisible())) await this.chooseMenu('View', 'Your Year')
    await year.waitFor()
    return year
      .getByRole('button', { name: /finished lines?$/ })
      .evaluateAll((days) => days.map(({ ariaLabel }) => ariaLabel))
  }

  /** Goes from Details back to the note.
   * @example await app.closeDetails()
   */
  async closeDetails(): Promise<void> {
    await this.liveEditor.getByRole('button', { name: 'Back to note' }).click()
  }

  private async openDetails(): Promise<Locator> {
    const details = this.liveEditor.getByRole('region', { name: 'Details' })
    if (!(await details.isVisible()))
      await this.liveEditor.getByRole('button', { name: 'Details' }).click()
    return details
  }

  private async findInDetails(list: string): Promise<Locator> {
    const details = await this.openDetails()
    const section = details.getByRole('region', { name: list })
    await section.waitFor()
    return section.getByRole('listitem')
  }

  /** Makes a category. LiveEditor opens its note.
   * @example await app.createCategory('Work')
   */
  async createCategory(name: string): Promise<void> {
    const form = await this.openNewCategory(name)
    await form.getByRole('button', { name: 'Create' }).click()
    await form.waitFor({ state: 'hidden' })
  }

  /** Opens the form of a new category, with this name in it and the caret behind the name.
   * @example const form = await app.openNewCategory('Work')
   */
  async openNewCategory(name: string): Promise<Locator> {
    // 0.33.0 and older say "Create category".
    await this.chooseInCategories(/^(?:New|Create) category…$/)
    const form = this.liveEditor.getByRole('form', {
      name: /^(?:New|Create) category$/,
    })
    await form.getByRole('textbox', { name: 'Name' }).fill(name)
    return form
  }

  /** Gives a category another name.
   * @example await app.renameCategory('Work', 'Office')
   */
  async renameCategory(from: string, to: string): Promise<void> {
    const form = await this.editCategory(from)
    await form.getByRole('textbox', { name: 'Name' }).fill(to)
    await form.getByRole('button', { name: 'Save' }).click()
    await form.waitFor({ state: 'hidden' })
    await this.press('Escape')
  }

  /** Deletes a category after its writing got another place.
   * @example await app.deleteCategory('Office', 'General')
   */
  async deleteCategory(name: string, destination: string): Promise<void> {
    const form = await this.openToDelete(name, destination)
    await form.getByRole('button', { name: 'Delete category' }).click()
    await form.waitFor({ state: 'hidden' })
    await this.press('Escape')
  }

  /** Opens the form of a category, with the place for its writing chosen.
   * @example const form = await app.openToDelete('Office', 'General')
   */
  async openToDelete(name: string, destination: string): Promise<Locator> {
    const form = await this.editCategory(name)
    await form
      .getByRole('combobox', { name: 'Move its writing to, then delete' })
      .selectOption(destination)
    return form
  }

  private async editCategory(name: string): Promise<Locator> {
    await this.chooseInCategories('Manage categories…')
    await this.liveEditor.getByRole('button', { name, exact: true }).click()
    return this.liveEditor.getByRole('form', { name: 'Edit category' })
  }

  private async chooseInCategories(option: string | RegExp): Promise<void> {
    await this.category.click()
    await this.liveEditor.getByRole('option', { name: option }).click()
  }

  /** Reads the names in the list of categories.
   * @example await app.readCategories() // => ['General', 'Work']
   */
  async readCategories(): Promise<string[]> {
    await this.category.click()
    const options = this.liveEditor.getByRole('option')
    await options.first().waitFor()
    // "New category…" and "Manage categories…" stand in the same list, without a label.
    const names = await options.evaluateAll((all) =>
      (all as HTMLElement[]).flatMap(({ ariaLabel, innerText }) =>
        ariaLabel
          ? [ariaLabel + (/ \(deleted\)/.exec(innerText)?.[0] ?? '')]
          : [],
      ),
    )
    await this.press('Escape')
    return names
  }

  /** Opens the note of a category.
   * @example await app.openCategory('Work')
   */
  async openCategory(name: string): Promise<void> {
    await this.chooseInCategories(name)
  }

  /** Waits for the window Settings, for example after ⌘,.
   * @example await (await app.findSettings()).getByRole('button', { name: 'Categories' }).click()
   */
  async findSettings(): Promise<Page> {
    const settings = await waitFor(async () => {
      const window = this.electron
        .windows()
        .find((window) => window.url().endsWith('/settings.html'))
      if (!window) throw new Error('Settings did not open.')
      return window
    })
    await this.isShown(settings)
    return settings
  }

  /** Waits for the window Settings, and goes through its sections to a switch.
   * @example await (await app.findSwitch('Clear finished lines')).click()
   */
  async findSwitch(name: string): Promise<Locator> {
    return this.findSetting((settings) =>
      settings.getByRole('switch', { name }),
    )
  }

  /** Waits for the window Settings, and goes to the button that takes the keys of a shortcut.
   * @param name - `Shortcut` or `Second shortcut`.
   * @example const shortcut = await app.findShortcut('Shortcut'); await shortcut.click(); await shortcut.press('Backspace')
   */
  async findShortcut(name: string): Promise<Locator> {
    return this.findSetting((settings) =>
      settings.getByRole('button', { name, exact: true }),
    )
  }

  private async findSetting(
    find: (settings: Page) => Locator,
  ): Promise<Locator> {
    const settings = await this.findSettings()
    const found = find(settings)
    await settings.getByRole('switch').first().waitFor()
    // A wide window lists its sections, and a narrow one has a menu for them. 0.30.0 has none.
    const list = settings
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('button')
    for (const section of await list.all())
      if (!(await found.isVisible())) await section.click()
    const menu = settings.getByRole('combobox', {
      name: 'Current settings section',
    })
    for (const section of await menu.locator('option').allInnerTexts())
      if (!(await found.isVisible())) await menu.selectOption(section)
    return found
  }

  /** Reads what the Mac has of CoreLive outside its windows: two icons, and the keys that work in every app. ⌘M and ⌘N
   * are there only while a window of CoreLive is in front.
   * @example await app.readMac() // => { hasDockIcon: true, hasMenuBarIcon: true, shortcuts: ['Alt+Space'] }
   */
  async readMac(): Promise<{
    hasDockIcon: boolean
    hasMenuBarIcon: boolean
    shortcuts: string[]
  }> {
    return this.electron.evaluate(() => {
      const { hasDockIcon, menuBarIcons, shortcuts } = globalThis.outside
      return {
        hasDockIcon,
        hasMenuBarIcon: menuBarIcons.size > 0,
        shortcuts: [...shortcuts].sort(),
      }
    })
  }

  /** Lets another app have these keys, before CoreLive asks for them.
   * @example await app.takeKeys('Control+Shift+B')
   */
  async takeKeys(keys: string): Promise<void> {
    await this.electron.evaluate((_, keys) => {
      globalThis.outside.takenKeys.add(keys)
    }, keys)
  }

  /** Signs in and connects this Mac in Settings ▸ Account. The window for the sign-in finds a session that is there
   * already, because the sign-in itself is not part of these tests.
   * @param session - The cookies of Clerk, each with its value.
   * @example await app.connect(person.session)
   */
  async connect(session: Record<string, string>): Promise<void> {
    await this.electron.evaluate(async (electron, cookies) => {
      for (const [name, value] of Object.entries(cookies))
        await electron.session.defaultSession.cookies.set({
          url: 'https://www.corelive.app',
          name,
          value,
          secure: true,
          // Without an end, the cookie would be gone after a restart.
          expirationDate: Date.now() / 1000 + 3600,
        })
    }, session)
    const signIn = (await this.openAccount()).getByRole('button', {
      name: 'Sign in',
    })
    await signIn.click()
    await signIn.waitFor({ state: 'hidden' })
    // LiveEditor comes to the front when the window for the sign-in has closed, so a person opens Settings again.
    await waitFor(async () => {
      if (
        this.electron
          .windows()
          .some((window) => window.url().endsWith('/login-shell'))
      )
        throw new Error('The window for the sign-in stays open.')
    })
    const account = await this.openAccount()
    await account.getByRole('button', { name: 'Connect this Mac' }).click()
    await account
      .getByRole('button', { name: 'Open CoreLive Dashboard' })
      .waitFor()
  }

  /** Opens Settings ▸ Account.
   * @example const account = await app.openAccount()
   */
  async openAccount(): Promise<Locator> {
    await this.pressMenuKey('⌘,')
    const settings = await this.findSettings()
    await settings
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('button', { name: 'Account' })
      .click()
    return settings.getByRole('region', { name: 'Account' })
  }

  /** Changes the connection of this Mac while CoreLive runs.
   * @example await app.setConnection('off')
   */
  async setConnection(connection: Network['connection']): Promise<void> {
    await this.electron.evaluate((_, connection) => {
      globalThis.outside.connection = connection
    }, connection)
  }

  /** Lets the connection go off when the server gets these words, before this Mac hears that they have arrived.
   * @example await app.breakConnectionAfter('Reply to Ada')
   */
  async breakConnectionAfter(words: string): Promise<void> {
    await this.electron.evaluate((_, words) => {
      globalThis.outside.breaksAfter = words
    }, words)
  }

  /** Sets the clock that LiveEditor reads, and stops it there.
   * @example await app.setClock(Date.parse('2026-12-31T23:59+09:00'))
   */
  async setClock(moment: number): Promise<void> {
    await this.liveEditor.clock.setFixedTime(moment)
  }

  /** Moves LiveEditor and changes its size, as a person does with the pointer.
   * @example await app.placeLiveEditor({ x: 140, y: 120, width: 520, height: 460 })
   */
  async placeLiveEditor(place: Rectangle): Promise<void> {
    const window = await this.electron.browserWindow(this.liveEditor)
    await window.evaluate((moved, place) => moved.setBounds(place), place)
  }

  /** Reads where LiveEditor is, and how large.
   * @example await app.readPlace() // => { x: 140, y: 120, width: 520, height: 460 }
   */
  async readPlace(): Promise<Rectangle> {
    const window = await this.electron.browserWindow(this.liveEditor)
    return window.evaluate((open) => open.getBounds())
  }

  /** Hides LiveEditor and shows it again, as somebody who comes back to it. CoreLive then asks for news.
   * @example await app.comeBack()
   */
  async comeBack(): Promise<void> {
    const toggle = async (): Promise<void> =>
      this.chooseMenu('Window', 'Show or Hide LiveEditor')
    const window = await this.electron.browserWindow(this.liveEditor)
    // Behind another window, LiveEditor would only come to the front.
    await this.startWriting()
    await toggle()
    // It saves the note before it hides.
    await waitFor(async () => {
      if (await window.evaluate((shown) => shown.isVisible()))
        throw new Error('LiveEditor did not hide.')
    })
    await toggle()
    await this.startWriting()
  }

  /** Quits CoreLive with ⌘Q, and waits until it has ended.
   * @throws When it crashed, or when a person would have seen something that the test did not expect.
   * @example await app.quit()
   */
  async quit(): Promise<void> {
    await this.expectNothingElse()
    await this.pressMenuKey('⌘Q')
    await this.hasQuit()
  }

  /** Waits until CoreLive has ended by itself, after Quit.
   * @throws When it crashed on the way.
   * @example await app.chooseMenu('CoreLive', 'Quit CoreLive'); await app.hasQuit()
   */
  async hasQuit(): Promise<void> {
    if (this.isRunning()) await once(this.process, 'exit')
    this.hasEnded = true
    const { exitCode, signalCode } = this.process
    if (exitCode !== 0)
      throw new Error(`CoreLive crashed: ${exitCode ?? signalCode}`)
  }

  /** Makes sure that no dialog is open that the test did not read, and that the Dock has no icon.
   * @example await this.expectNothingElse()
   */
  private async expectNothingElse(): Promise<void> {
    const dialogs = await this.electron.evaluate(() =>
      globalThis.outside.dialogs.map(({ options }) => options),
    )
    if (dialogs.length > 0)
      throw new Error(`CoreLive shows a dialog: ${JSON.stringify(dialogs)}`)
    const type = execFileSync(
      '/usr/bin/lsappinfo',
      ['info', '-only', 'ApplicationType', String(this.process.pid)],
      { encoding: 'utf8' },
    )
    if (!type.includes('"BackgroundOnly"'))
      throw new Error(`CoreLive has an icon in the Dock. ${type}`)
  }

  /** Ends the process without a warning, as a crash or an empty battery does.
   * @example await app.crash()
   */
  async crash(): Promise<void> {
    this.kill()
    this.hasEnded = true
    if (this.isRunning()) await once(this.process, 'exit')
  }

  /**
   * Types, and ends the process without a warning while CoreLive saves these words.
   * @param words - What the save is about.
   * @param milliseconds - How long the save has been running by then.
   * @example await app.crashWhileSaving('Call the dentist', 10)
   */
  async crashWhileSaving(words: string, milliseconds: number): Promise<void> {
    const before = listFiles(this.data)
    await this.type(words)
    const limit = Date.now() + APPEAR_LIMIT_MS
    // A save takes some milliseconds, so nothing else may run between its first change and the end.
    while (listFiles(this.data) === before)
      if (Date.now() > limit) throw new Error('CoreLive did not save.')
    const moment = performance.now() + milliseconds
    while (performance.now() < moment);
    await this.crash()
  }

  /** Saves a picture of each open window.
   * @example await app.takePictures('failures/a-line-is-finished')
   */
  async takePictures(folder: string): Promise<void> {
    // A window that hangs must not cost the picture of the next one.
    await Promise.allSettled(
      this.electron.windows().map(async (window, index) =>
        window.screenshot({
          path: join(folder, `window-${index + 1}.png`),
          timeout: APPEAR_LIMIT_MS,
        }),
      ),
    )
  }

  /** Quits CoreLive after a test when the test did not.
   * @throws What {@link quit} throws, or that CoreLive does not quit. Its windows stay open for a picture then.
   * @example await app.end()
   */
  async end(): Promise<void> {
    if (this.hasEnded) return
    // It ended without being asked.
    if (!this.isRunning()) return this.hasQuit()
    const limit = new AbortController()
    await Promise.race([
      this.quit(),
      delay(QUIT_LIMIT_MS, null, { signal: limit.signal }).then(() => {
        throw new Error('CoreLive did not quit.')
      }),
    ])
    limit.abort()
  }

  /** Asks CoreLive to end, and it may still save.
   * @param signal - `SIGTERM` comes from `kill` and from macOS, `SIGINT` from Control+C, and `SIGHUP` from a closed Terminal window.
   * @example app.askToEnd('SIGINT')
   */
  askToEnd(signal: 'SIGTERM' | 'SIGINT' | 'SIGHUP' = 'SIGTERM'): void {
    this.process.kill(signal)
  }

  /** Ends the process when it still runs, so that a failed test leaves none behind.
   * @example app.kill()
   */
  kill(): void {
    if (this.isRunning()) this.process.kill('SIGKILL')
  }

  private isRunning(): boolean {
    const { exitCode, signalCode } = this.process
    return exitCode === null && signalCode === null
  }
}

declare global {
  /** What `hidden.cjs` keeps in the main process. */
  var outside: {
    connection: 'on' | 'off'
    breaksAfter: string | null
    dialogs: {
      kind: 'message' | 'open' | 'save'
      options: MessageBoxOptions
      answer: (answer: MessageBoxReturnValue | OpenDialogReturnValue) => void
    }[]
    hasDockIcon: boolean
    menuBarIcons: Set<unknown>
    shortcuts: Set<string>
    takenKeys: Set<string>
    listMenu: () => {
      menu: string
      label: string
      shortcut: string
      item: MenuItem
    }[]
    choose: (item: MenuItem) => void
  }
}
