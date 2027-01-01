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
  type CDPSession,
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

  test('a finished line without words goes away with one more Backspace', async () => {
    // Arrange
    await write('One\n- [x] Tea')

    // Act
    for (const key of ['Backspace', 'Backspace', 'Backspace'])
      await page.keyboard.press(key)

    // Assert
    expect(await note.inputValue()).toBe('One\n- [x] ')

    // Act
    await page.keyboard.press('Backspace')

    // Assert
    expect(await note.inputValue()).toBe('One\n')
  })

  // Value: protects=the characters that nobody selected; fails_when=a cut takes the indentation or the mark of the next line along; no_claim=Backspace, which joins both lines without them.
  test.each([
    [NOTE, 'One- [x] Water the plants\nLast'],
    ['One\n  - [x] Two', 'One  - [x] Two'],
  ])(
    'a cut of a line break takes only that, so that it can be put back',
    async (text, left) => {
      // Arrange
      await write(text)
      await select(3, 4)

      // Act
      await page.keyboard.press('Meta+x')

      // Assert
      expect(await note.inputValue()).toBe(left)

      // Act
      await page.keyboard.press('Meta+v')

      // Assert
      expect(await note.inputValue()).toBe(text)
    },
  )

  // Value: protects=the last places of a full note; fails_when=a line break takes one, and a letter is lost; no_claim=a text that is too long for the note anyway.
  test.each([
    ['a typed letter', 'Z', async (): Promise<void> => page.keyboard.type('Z')],
    [
      'a dictated text',
      'Dictated words',
      async (): Promise<void> => page.keyboard.insertText('Dictated words'),
    ],
  ])(
    'in a note that has room for just that, %s behind the last finished line is written',
    async (_what, text, bring) => {
      // Arrange
      const limit = await note.evaluate(
        (field: HTMLTextAreaElement) => field.maxLength,
      )
      const end = limit - text.length
      // Short rows, because the browser needs seconds to lay out one of this length.
      const rows = `${'x'.repeat(99)}\n`.repeat(limit / 100)
      await write(`${rows.slice(0, end - 9)}\n- [x] A`)
      await select(1)
      await page.keyboard.type('x')
      await select(end)

      // Act
      await bring()

      // Assert
      const written = await note.inputValue()
      expect(written.slice(end - 8)).toBe(`\n- [x] A${text}`)
      expect(await caret()).toEqual([limit, limit])
      await write('')
    },
  )

  test('after Command+Return in the middle of a line, the next letters begin a new line', async () => {
    // Arrange
    await write('Water the plants\nLast')
    await select(5)
    await page.keyboard.press('Meta+Enter')
    await expect
      .poll(async () => note.inputValue())
      .toBe('- [x] Water the plants\nLast')

    // Act
    await page.keyboard.type('Call Ada')

    // Assert
    expect(await note.inputValue()).toBe(
      '- [x] Water the plants\nCall Ada\nLast',
    )
  })

  // Value: protects=the words and the finish of a line; fails_when=Command+Z writes words from before a finish into the note, or Shift+Command+Z finishes nothing; no_claim=other orders, see DurableEditorStore.histories.test.ts.
  test('Command+Z opens the line that was just finished, takes nothing else, and leaves typing to the browser', async () => {
    // Arrange
    await write('Water the plants')
    await page.keyboard.press('Meta+Enter')
    await expect
      .poll(async () => note.inputValue())
      .toBe('- [x] Water the plants')

    // Act: the second press has nothing left to take back.
    await page.keyboard.press('Meta+z')
    await page.keyboard.press('Meta+z')

    // Assert
    await expect.poll(async () => note.inputValue()).toBe('Water the plants')

    // Act
    await page.keyboard.press('Meta+Shift+z')

    // Assert
    await expect
      .poll(async () => note.inputValue())
      .toBe('- [x] Water the plants')

    // Act
    await page.keyboard.type('Call Ada')
    await page.keyboard.press('Meta+z')

    // Assert: the browser takes the typing back, in one step or two, and the line stays finished.
    await expect
      .poll(async () => note.inputValue())
      .toMatch(/^- \[x\] Water the plants\n?C?$/)
  })

  // Value: protects=whole words for somebody who dictates; fails_when=text that comes without a key joins the line that was just finished, or the next letters land inside a word; no_claim=text that another app sets through accessibility, see the pull request.
  describe('text without a key after a finish', () => {
    let session: CDPSession
    beforeAll(async () => {
      session = await page.context().newCDPSession(page)
    })
    afterAll(async () => session.detach())

    /** Composes like dictation: the words grow, and are written at the end. */
    const compose = async (text: string): Promise<void> => {
      for (const length of [4, text.length])
        await session.send('Input.imeSetComposition', {
          text: text.slice(0, length),
          selectionStart: length,
          selectionEnd: length,
        })
      await session.send('Input.insertText', { text })
    }
    const insert = async (text: string): Promise<void> => {
      await session.send('Input.insertText', { text })
    }

    test.each([
      ['inserted', 'at the end of', 16, insert],
      ['inserted', 'in the middle of', 5, insert],
      ['composed', 'at the end of', 16, compose],
      ['composed', 'in the middle of', 5, compose],
    ])(
      '%s words with the caret %s the line stand whole on the next line, and typing goes on behind them',
      async (_how, _where, caret, bring) => {
        // Arrange
        await write('Water the plants\nLast')
        await select(caret)
        await page.keyboard.press('Meta+Enter')
        await expect
          .poll(async () => note.inputValue())
          .toBe('- [x] Water the plants\nLast')

        // Act
        await bring('Dictated words')
        await page.keyboard.type(' and more')

        // Assert
        await expect
          .poll(async () => note.inputValue())
          .toBe('- [x] Water the plants\nDictated words and more\nLast')
      },
    )

    // Value: protects=every character of a text that no key wrote; fails_when=the space that it begins with is dropped; no_claim=whether that space is wanted.
    test('a text that begins with a space keeps it on the next line', async () => {
      // Arrange
      await write('Tea')
      await page.keyboard.press('Meta+Enter')
      await expect.poll(async () => note.inputValue()).toBe('- [x] Tea')

      // Act
      await insert(' コード')

      // Assert
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Tea\n コード')
    })

    test('a word that is inserted into the finished line after something else moved the caret stays in the line', async () => {
      // Arrange
      await write('Call dentist')
      await page.keyboard.press('Meta+Enter')
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Call dentist')

      // Act: VoiceOver and dictation move it without a key.
      await select(11)
      await insert('the ')

      // Assert
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Call the dentist')
    })

    test('after a composed word was canceled, the next letters stand below the finished line', async () => {
      // Arrange
      await write('Water the plants')
      await page.keyboard.press('Meta+Enter')
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Water the plants')

      // Act
      for (const text of ['か', ''])
        await session.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        })
      await page.keyboard.type('Call Ada')

      // Assert
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Water the plants\nCall Ada')
    })

    test('words that are inserted before the finish is saved stay whole too', async () => {
      // Arrange
      await write('Water the plants')

      // Act
      await page.keyboard.press('Meta+Enter')
      await insert('Dictated words')
      await page.keyboard.type(' and more')

      // Assert
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Water the plants\nDictated words and more')
    })

    // Value: protects=the order of letters; fails_when=a text that follows at once lands inside the one before it, or a single sign behind the caret; no_claim=how a dictation app cuts its text.
    test.each<[texts: string[], note: string]>([
      [['→'], '→ more'],
      [['→', '→'], '→→ more'],
      [['Dictated words', ' and'], 'Dictated words and more'],
      [['One', ' two', ' three', '!', ' 😀'], 'One two three! 😀 more'],
      [['aaa', 'a', 'aa'], 'aaaaaa more'],
      [['First', '\nNext', ' and'], 'First\nNext and more'],
      [['One\ntwo', ' three'], 'One\ntwo three more'],
    ])(
      '%j, one right after the other, stand in their order on the next line',
      async (texts, written) => {
        // Arrange: the caret stands at the end of the line, in the middle of it, and behind a finish that is not saved yet.
        for (const [caret, isSaved] of [
          [16, true],
          [5, true],
          [16, false],
          [5, false],
        ] as const) {
          await write('Water the plants\nLast')
          await select(caret)
          await page.keyboard.press('Meta+Enter')
          if (isSaved)
            await expect
              .poll(async () => note.inputValue())
              .toBe('- [x] Water the plants\nLast')

          // Act
          await Promise.all(texts.map(insert))
          await page.keyboard.type(' more')

          // Assert
          await expect
            .poll(async () => note.inputValue())
            .toBe(`- [x] Water the plants\n${written}\nLast`)
        }
      },
    )

    test('Backspace right after a dictated text takes its last letter', async () => {
      // Arrange
      await write('Water the plants')
      await page.keyboard.press('Meta+Enter')
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Water the plants')

      // Act
      await Promise.all([
        insert('Dictated words'),
        page.keyboard.press('Backspace'),
      ])

      // Assert
      await expect
        .poll(async () => note.inputValue())
        .toBe('- [x] Water the plants\nDictated word')
    })
  })

  describe('a finished line and its record', () => {
    /** Makes the words of each test its own, because they share one history. */
    let lines = 0
    /** The check mark of the line with these words. */
    const rowOf = (words: string): Locator =>
      page.getByRole('button', { name: `Open the line again: ${words}` })
    /** The words of all lines that Details lists. */
    const titles = async (): Promise<string[]> =>
      page.evaluate(async () => {
        const { workspace } = window.liveEditorAPI!
        const { generation } = await workspace!.snapshot()
        const history = await workspace!.undoHistory(generation, 0, 100, '')
        return history.completions.map(({ title }) => title)
      })
    const press = async (keys: readonly string[]): Promise<void> => {
      for (const key of keys) await page.keyboard.press(key)
    }

    /** Writes a note and finishes the row that has these words. */
    const finish = async (text: string, words: string): Promise<void> => {
      // The check mark of the last test was at the same place, and two quick clicks there are one press.
      await page.waitForTimeout(500)
      await write(text)
      await select(text.indexOf(words) + words.length)
      await page.keyboard.press('Meta+Enter')
      await rowOf(words).waitFor()
    }

    // Value: protects=one record for one finished line; fails_when=an edit around a line cuts it off from its record, so
    // that its check mark opens the words and Details still lists them; no_claim=lines that main cleared.
    test.each<
      [
        what: string,
        note: string,
        opened: string,
        act: (words: string) => Promise<void>,
      ]
    >([
      [
        'Return behind it and Backspace',
        '%',
        '%',
        async (): Promise<void> => press(['Enter', 'Backspace']),
      ],
      [
        'deleting the empty row above it',
        '\n%',
        '%',
        async (): Promise<void> => {
          await select(0)
          await press(['Delete'])
        },
      ],
      [
        'deleting the line above it',
        'Above\n%',
        '%',
        async (): Promise<void> => {
          await select(0, 6)
          await press(['Backspace'])
        },
      ],
      [
        'deleting the line below it',
        '%\nBelow',
        '%',
        async (): Promise<void> => {
          const end = (await note.inputValue()).length
          await select(end - 6, end)
          await press(['Backspace'])
        },
      ],
    ])('stay together after %s', async (_what, text, opened, act) => {
      // Arrange
      const words = `Pay for ${++lines} plants`
      await finish(text.replace('%', words), words)
      const before = await titles()
      expect(before.filter((title) => title === words)).toEqual([words])

      // Act
      await act(words)
      await rowOf(words).click()
      await rowOf(words).waitFor({ state: 'detached' })

      // Assert
      await expect
        .poll(async () => (await titles()).includes(words))
        .toBe(false)
      expect(await note.inputValue()).toBe(opened.replace('%', words))
    })

    // Value: protects=the record of every line; fails_when=a line that was split, deleted or cut gets a record because its words look right; no_claim=that it gets its own one back, which 0.34.0 did not do either.
    test.each<
      [what: string, note: string, act: (words: string) => Promise<void>]
    >([
      [
        'Return inside it and Backspace',
        '%',
        async (): Promise<void> =>
          press(['Alt+ArrowLeft', 'Enter', 'Backspace']),
      ],
      [
        'deleting it and Command+Z',
        'Above\n%',
        async (words): Promise<void> => {
          await select(6, 12 + words.length)
          await press(['Backspace', 'Meta+z'])
        },
      ],
      [
        'cutting it and pasting it lower',
        '%\nBelow\n',
        async (words): Promise<void> => {
          await select(0, 7 + words.length)
          await press(['Meta+x', 'Meta+ArrowDown', 'Meta+v'])
        },
      ],
    ])(
      'part after %s: the check mark is only text, and Details keeps the line',
      async (_what, text, act) => {
        // Arrange
        const words = `Pay for ${++lines} plants`
        await finish(text.replace('%', words), words)

        // Act
        await act(words)
        await rowOf(words).click()
        await rowOf(words).waitFor({ state: 'detached' })

        // Assert
        expect(await note.inputValue()).toContain(words)
        expect(await titles()).toContain(words)
      },
    )

    // Value: protects=what an agent did; fails_when=Command+Z puts the records of two equal lines back to where they were before the agent; no_claim=that these lines keep a record.
    test('Command+Z for typing leaves the order of an agent alone', async () => {
      // Arrange
      const words = `Same ${++lines}`
      await finish(`${words}\n${words}\nB`, words)
      await select(words.length * 2 + 7)
      await page.keyboard.press('Meta+Enter')
      await expect.poll(async () => rowOf(words).count()).toBe(2)
      await select((await note.inputValue()).length)
      await page.keyboard.type('!')
      const recordsNow = async (): Promise<(string | undefined)[]> =>
        page.evaluate(async () => {
          const { workspace } = window.liveEditorAPI!
          const snapshot = await workspace!.snapshot()
          if (snapshot.phase !== 'ready') return []
          const { rows } = snapshot.workspace.draft
          return rows.at(-1)?.text === 'B!' || rows.at(-1)?.text === 'B'
            ? rows.map(({ completionId }) => completionId)
            : []
        })
      await expect.poll(async () => (await recordsNow()).length).toBe(3)
      const [first, second] = await recordsNow()
      expect(first).not.toBe(second)

      // Act
      await page.evaluate(async () => {
        const { workspace } = window.liveEditorAPI!
        const snapshot = await workspace!.snapshot()
        if (snapshot.phase !== 'ready') return
        const { selectedCategoryId, draft } = snapshot.workspace
        const [above, below, last] = draft.rows
        await workspace!.command(snapshot.generation, {
          type: 'save',
          commandId: crypto.randomUUID(),
          categoryId: selectedCategoryId,
          baseRevision: draft.revision,
          rows: [below!, above!, last!],
        })
      })
      await page.keyboard.press('Meta+z')
      await page.waitForTimeout(900)

      // Assert
      expect(await note.inputValue()).toMatch(/\nB$/)
      const [above, below] = await recordsNow()
      expect(above).not.toBe(first)
      expect(below).not.toBe(second)
    })

    // Value: protects=the words of Details and Your year; fails_when=new words for a finished line stay in the note alone; no_claim=the time, which WorkspaceService covers.
    test.each<[what: string, keys: string[]]>([
      ['typed over the old ones', ['Meta+Shift+ArrowLeft']],
      [
        'typed after the old ones were deleted',
        ['Alt+Shift+ArrowLeft', 'Backspace'],
      ],
    ])('new words, %s, reach the record', async (_what, keys) => {
      // Arrange
      const [old, corrected] = [`Taa${++lines}`, `Soup${lines}`]
      await finish(`${old}\nBelow`, old)

      // Act
      await press(keys)
      await page.keyboard.type(corrected)
      await press(['ArrowDown'])

      // Assert
      expect(await note.inputValue()).toBe(`- [x] ${corrected}\nBelow`)
      await expect.poll(titles).toContain(corrected)
      expect(await titles()).not.toContain(old)
    })

    test('a check mark opens a line that was corrected a moment ago, with its new words', async () => {
      // Arrange
      await finish('Pay teh rent', 'Pay teh rent')

      // Act
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.type('X')
      await rowOf('Pay teh renXt').click()

      // Assert
      await expect.poll(async () => note.inputValue()).toBe('Pay teh renXt')
      await expect
        .poll(async () =>
          (await titles()).filter((title) => title.startsWith('Pay teh ren')),
        )
        .toEqual([])
    })
  })

  // Value: protects=a fast writer; fails_when=letters typed while the finish is being saved go into the finished line and open it; no_claim=an input method.
  test('letters typed right after Command+Return begin the next line', async () => {
    // Arrange
    await write('Pay the rent')

    // Act
    await page.keyboard.press('Meta+Enter')
    await page.keyboard.type('Next')

    // Assert
    await expect
      .poll(async () => note.inputValue())
      .toBe('- [x] Pay the rent\nNext')
  })

  // Value: protects=dictation and the emoji panel, which write without a key; fails_when=the caret ends inside the new words; no_claim=macOS itself.
  test('a text that comes without a key begins the next line, and the one after it goes on there', async () => {
    // Arrange
    await write('Pay the rent')
    await page.keyboard.press('Meta+Enter')
    await expect.poll(async () => note.inputValue()).toBe('- [x] Pay the rent')

    // Act
    await page.keyboard.insertText('Call the bank')
    await page.keyboard.insertText(' tomorrow')

    // Assert
    expect(await note.inputValue()).toBe(
      '- [x] Pay the rent\nCall the bank tomorrow',
    )
  })

  test('a word that is dropped at the edge of a finished line becomes its first word', async () => {
    // Arrange
    await write('Word here\nPay the rent')
    await page.keyboard.press('Meta+Enter')
    await expect
      .poll(async () => note.inputValue())
      .toBe('Word here\n- [x] Pay the rent')
    await select(0, 5)
    const { x, y } = (await note.boundingBox())!

    // Act
    await page.mouse.move(x + 35, y + 28)
    await page.mouse.down()
    // The browser waits a moment before a press on chosen words becomes a drag.
    await page.waitForTimeout(300)
    await page.mouse.move(x + 41, y + 32, { steps: 4 })
    await page.mouse.move(x + 24, y + 52, { steps: 10 })
    await page.mouse.up()

    // Assert
    await expect
      .poll(async () => note.inputValue())
      .toBe('here\n- [x] Word Pay the rent')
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
