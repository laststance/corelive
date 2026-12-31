// @vitest-environment node
/**
 * @fileoverview The hidden `- [x] ` of the note in a real Chromium, with real keys and the built LiveEditor.
 *
 * Value: protects=the words of the writer, which must not move and of which no character may go away; fails_when=a new
 * Electron or Chromium draws the font in another way, or a key leaves a part of a mark behind; no_claim=the Chromium
 * inside Electron, which the QA in the real app looks at.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

const desktop = resolve(import.meta.dirname, '..')
const scratch = mkdtempSync(join(tmpdir(), 'corelive-line-marks-test-'))

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

describe.skipIf(
  !existsSync(resolve(desktop, 'dist-electron/renderer/index.html')),
)('the hidden marks of the note in Chromium', () => {
  let browser: Browser
  let page: Page
  let note: Locator
  let stop: () => void

  beforeAll(async () => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/qa-offline-editor.ts',
        '--fixture',
        'local-only',
      ],
      {
        cwd: desktop,
        stdio: ['ignore', 'pipe', 'inherit'],
        // Another test counts what the fixtures leave in the usual folder.
        env: { ...process.env, TMPDIR: scratch },
      },
    )
    stop = () => void child.kill('SIGTERM')
    const url = await new Promise<string>((found, failed) => {
      let output = ''
      child.stdout.on('data', (chunk: Buffer) => {
        output += String(chunk)
        const answer = /"url":"([^"]+)"/.exec(output)?.[1]
        if (answer) found(answer)
      })
      child.once('exit', () => failed(new Error('The fixture ended early')))
    })
    browser = await chromium.launch({ channel: 'chromium' })
    page = await browser.newPage({ viewport: { width: 480, height: 640 } })
    await page.goto(url)
    note = page.getByRole('textbox', { name: 'Write one thing' })
  }, 60_000)

  afterAll(async () => {
    await browser?.close()
    stop?.()
  })

  /** Empties the note and types a new one. */
  const write = async (text: string): Promise<void> => {
    await note.click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText(text)
    expect(await note.inputValue()).toBe(text)
  }
  const select = async (start: number, end = start): Promise<void> =>
    note.evaluate(
      (field: HTMLTextAreaElement, range) => {
        field.focus()
        field.setSelectionRange(range[0]!, range[1]!)
      },
      [start, end],
    )
  const caret = async (): Promise<number[]> =>
    note.evaluate((field: HTMLTextAreaElement) => [
      field.selectionStart,
      field.selectionEnd,
    ])

  /** Measures words in the font of the note: where they start and how wide they are.
   * @param text - One row; its words start behind the first `hidden` characters.
   */
  const place = async (text: string, hidden: number): Promise<number[]> =>
    note.evaluate(
      (field: HTMLTextAreaElement, [row, from]) => {
        const { fontFamily, fontSize } = getComputedStyle(field)
        const copy = document.createElement('div')
        copy.style.cssText = `position:fixed;left:0;white-space:pre-wrap;font-size:${fontSize};font-family:${fontFamily}`
        copy.textContent = row
        document.body.append(copy)
        const range = document.createRange()
        range.setStart(copy.firstChild!, from)
        range.setEnd(copy.firstChild!, row.length)
        const { left, width } = range.getBoundingClientRect()
        copy.remove()
        return [left, width]
      },
      [text, hidden] as const,
    )

  describe('the place of the words', () => {
    beforeEach(async () => write('- [x] A finished line'))

    test.each([
      'Water the plants',
      '請求書を送る',
      'שלום עולם',
      'مرحبا بالعالم',
      '😀 A party - [y] or [x] not',
      '-- a [link](https://corelive.app)',
    ])(
      '"%s" stands at the same place with a mark and without',
      async (words) => {
        // Act
        const open = await place(words, 0)

        // Assert
        expect(await place(`- [x] ${words}`, 6)).toEqual(open)
        expect(await place(`- [ ] ${words}`, 6)).toEqual(open)
        expect(open[1]).toBeGreaterThan(20)
      },
    )

    test('a mark that is not at the start of a row keeps its width', async () => {
      // Arrange
      await write('Type - [x] here\n- [x] Two')

      // Act
      const [left] = await place('- [x] Two', 6)

      // Assert: the whole note shows its marks as characters
      expect(left).toBeGreaterThan(20)
    })
  })

  const NOTE = 'One\n- [x] Water the plants\nLast'

  test.each<
    [what: string, start: number, end: number, key: string, result: string]
  >([
    [
      'delete before the first word',
      10,
      10,
      'Backspace',
      'One\nWater the plants\nLast',
    ],
    [
      'option delete there',
      10,
      10,
      'Alt+Backspace',
      'One\nWater the plants\nLast',
    ],
    [
      'command delete there',
      10,
      10,
      'Meta+Backspace',
      'One\nWater the plants\nLast',
    ],
    [
      'command delete in the words',
      16,
      16,
      'Meta+Backspace',
      'One\n- [x] the plants\nLast',
    ],
    [
      'option delete behind the first word',
      15,
      15,
      'Alt+Backspace',
      'One\n- [x]  the plants\nLast',
    ],
    [
      'return before the first word',
      10,
      10,
      'Enter',
      'One\n\n- [x] Water the plants\nLast',
    ],
    [
      'forward delete at the end of the row above',
      3,
      3,
      'Delete',
      'OneWater the plants\nLast',
    ],
    [
      'option forward delete there',
      3,
      3,
      'Alt+Delete',
      'OneWater the plants\nLast',
    ],
    ['control K there', 3, 3, 'Control+k', 'OneWater the plants\nLast'],
    [
      'a letter for the first word',
      4,
      15,
      'X',
      'One\n- [x] X the plants\nLast',
    ],
    [
      'delete for the row above',
      0,
      4,
      'Backspace',
      '- [x] Water the plants\nLast',
    ],
    ['a letter for the row above', 0, 4, 'X', 'XWater the plants\nLast'],
    ['delete for everything', 0, 31, 'Backspace', ''],
  ])(
    '%s leaves no part of a mark, and Command+Z brings every character back',
    async (_what, start, end, key, result) => {
      // Arrange
      await write(NOTE)
      await select(start, end)

      // Act
      await page.keyboard.press(key)

      // Assert
      expect(await note.inputValue()).toBe(result)

      // Act
      await page.keyboard.press('Meta+z')

      // Assert
      expect(await note.inputValue()).toBe(NOTE)
    },
  )

  test('joining a row keeps the indentation that nobody chose', async () => {
    // Arrange
    await write('One\n  - [x] Two')
    await select(3)

    // Act
    await page.keyboard.press('Delete')

    // Assert
    expect(await note.inputValue()).toBe('One  Two')

    // Act
    await page.keyboard.press('Meta+z')

    // Assert
    expect(await note.inputValue()).toBe('One\n  - [x] Two')
  })

  test('a finished line whose letters are all deleted is an open line for the next words', async () => {
    // Arrange
    await write('One\n- [x] Tea')

    // Act
    for (const key of [
      'Backspace',
      'Backspace',
      'Backspace',
      'M',
      'i',
      'l',
      'k',
    ])
      await page.keyboard.press(key)

    // Assert
    expect(await note.inputValue()).toBe('One\nMilk')
  })

  test('a cut takes exactly what the clipboard has, so that it can be put back', async () => {
    // Arrange
    await write(NOTE)
    await select(3, 4)

    // Act
    await page.keyboard.press('Meta+x')

    // Assert
    expect(await note.inputValue()).toBe('OneWater the plants\nLast')

    // Act
    await page.keyboard.press('Meta+v')

    // Assert
    expect(await note.inputValue()).toBe(NOTE)
  })

  test('the arrow keys step over a mark', async () => {
    // Arrange
    await write(NOTE)

    // Act / Assert
    await select(10)
    await page.keyboard.press('ArrowLeft')
    expect(await caret()).toEqual([3, 3])
    await page.keyboard.press('ArrowRight')
    expect(await caret()).toEqual([10, 10])
    await select(12)
    await page.keyboard.press('Meta+ArrowLeft')
    expect(await caret()).toEqual([10, 10])
    await select(0)
    await page.keyboard.press('ArrowDown')
    expect(await caret()).toEqual([10, 10])
    await select(11)
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Shift+ArrowLeft')
    expect(await caret()).toEqual([3, 11])
  })

  test('Select All takes the characters that the file has', async () => {
    // Arrange
    await write(NOTE)

    // Act
    await page.keyboard.press('Meta+a')

    // Assert
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(NOTE)
  })
})
