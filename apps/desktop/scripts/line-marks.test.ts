// @vitest-environment node
/**
 * @fileoverview The hidden `- [x] ` of the note in a real Chromium, with real keys and the built LiveEditor.
 *
 * Value: protects=the words of the writer, which must not move and of which no character may go away; fails_when=a new
 * Electron or Chromium draws the font in another way, or a key leaves a part of a mark behind; no_claim=the Chromium
 * inside Electron, which the QA in the real app looks at.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { isEditorBuilt, openNotePage, type NotePage } from './openNotePage'

describe.skipIf(!isEditorBuilt)(
  'the hidden marks of the note in Chromium',
  () => {
    let editor: NotePage
    beforeAll(async () => {
      editor = await openNotePage()
    }, 60_000)
    afterAll(async () => editor?.close())

    /** Measures words in the font of the note: where they start and how wide they are.
     * @param text - One row; its words start behind the first `hidden` characters.
     */
    const place = async (text: string, hidden: number): Promise<number[]> =>
      editor.note.evaluate(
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
      beforeEach(async () => editor.write('- [x] A finished line'))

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
        await editor.write('Type - [x] here\n- [x] Two')

        // Act
        const [left] = await place('- [x] Two', 6)

        // Assert: the whole note shows its marks as characters
        expect(left).toBeGreaterThan(20)
      })
    })

    const NOTE = 'One\n- [x] Water the plants\nLast'

    // Value: protects=the characters around a mark that nobody can see; fails_when=a key takes more or less than the browser does, as in 0.35.0; no_claim=the record of the line, see finished-lines.test.ts.
    test.each<
      [what: string, start: number, end: number, key: string, result: string]
    >([
      [
        'delete before the first word',
        10,
        10,
        'Backspace',
        'One\n- [x]Water the plants\nLast',
      ],
      [
        'option delete there',
        10,
        10,
        'Alt+Backspace',
        'One\n- [xWater the plants\nLast',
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
        'One\nthe plants\nLast',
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
        'One\n- [x] \nWater the plants\nLast',
      ],
      [
        'forward delete at the end of the row above',
        3,
        3,
        'Delete',
        'One- [x] Water the plants\nLast',
      ],
      [
        'option forward delete there',
        3,
        3,
        'Alt+Delete',
        'One- [x] Water the plants\nLast',
      ],
      ['control K there', 3, 3, 'Control+k', 'One- [x] Water the plants\nLast'],
      ['a letter for the first word', 4, 15, 'X', 'One\nX the plants\nLast'],
      [
        'delete for the row above',
        0,
        4,
        'Backspace',
        '- [x] Water the plants\nLast',
      ],
      [
        'a letter for the row above',
        0,
        4,
        'X',
        'X- [x] Water the plants\nLast',
      ],
      ['delete for everything', 0, 31, 'Backspace', ''],
    ])(
      '%s takes only what it says, and Command+Z brings every character back',
      async (_what, start, end, key, result) => {
        // Arrange
        await editor.write(NOTE)
        await editor.select(start, end)

        // Act
        await editor.press(key)

        // Assert
        expect(await editor.text()).toBe(result)

        // Act
        await editor.press('Meta+z')

        // Assert
        expect(await editor.text()).toBe(NOTE)
      },
    )

    test('joining a row takes only the line break', async () => {
      // Arrange
      await editor.write('One\n  - [x] Two')
      await editor.select(3)

      // Act
      await editor.press('Delete')

      // Assert
      expect(await editor.text()).toBe('One  - [x] Two')

      // Act
      await editor.press('Meta+z')

      // Assert
      expect(await editor.text()).toBe('One\n  - [x] Two')
    })

    // Value: protects=the characters that nobody selected; fails_when=a cut takes the indentation or the mark of the next line along; no_claim=Backspace on the same selection, which goes the same way.
    test.each([
      [NOTE, 'One- [x] Water the plants\nLast'],
      ['One\n  - [x] Two', 'One  - [x] Two'],
    ])(
      'a cut of a line break takes only that, so that it can be put back',
      async (text, left) => {
        // Arrange
        await editor.write(text)
        await editor.select(3, 4)

        // Act
        await editor.press('Meta+x')

        // Assert
        expect(await editor.text()).toBe(left)

        // Act
        await editor.press('Meta+v')

        // Assert
        expect(await editor.text()).toBe(text)
      },
    )

    // Value: protects=whole words for somebody who dictates; fails_when=text that comes without a key joins the line that was just finished, or the next letters land inside a word; no_claim=text that another app sets through accessibility, see the pull request.
    describe('text without a key after a finish', () => {
      /** Composes like dictation: the words grow, and are written at the end. */
      const compose = async (text: string): Promise<void> => {
        for (const length of [4, text.length])
          await editor.session.send('Input.imeSetComposition', {
            text: text.slice(0, length),
            selectionStart: length,
            selectionEnd: length,
          })
        await editor.session.send('Input.insertText', { text })
      }
      const insert = async (text: string): Promise<void> => {
        await editor.session.send('Input.insertText', { text })
      }

      test.each([
        ['inserted', insert],
        ['composed', compose],
      ])(
        '%s words stand whole on the next line, and typing goes on behind them',
        async (_how, bring) => {
          // Arrange
          await editor.write('Water the plants\nLast')
          await editor.select(16)
          await editor.press('Meta+Enter')
          await expect.poll(editor.text).toBe('- [x] Water the plants\nLast')

          // Act
          await bring('Dictated words')
          await editor.page.keyboard.type(' and more')

          // Assert
          await expect
            .poll(editor.text)
            .toBe('- [x] Water the plants\nDictated words and more\nLast')
        },
      )

      // Value: protects=every character of a text that no key wrote; fails_when=the space that it begins with is dropped; no_claim=whether that space is wanted.
      test('a text that begins with a space keeps it on the next line', async () => {
        // Arrange
        await editor.write('Tea')
        await editor.press('Meta+Enter')
        await expect.poll(editor.text).toBe('- [x] Tea')

        // Act
        await insert(' コード')

        // Assert
        await expect.poll(editor.text).toBe('- [x] Tea\n コード')
      })

      test('a word that is inserted into the finished line after something else moved the caret stays in the line', async () => {
        // Arrange
        await editor.write('Call dentist')
        await editor.press('Meta+Enter')
        await expect.poll(editor.text).toBe('- [x] Call dentist')

        // Act: VoiceOver and dictation move it without a key.
        await editor.select(11)
        await insert('the ')

        // Assert
        await expect.poll(editor.text).toBe('- [x] Call the dentist')
      })

      test('after a composed word was canceled, the next letters stand below the finished line', async () => {
        // Arrange
        await editor.write('Water the plants')
        await editor.press('Meta+Enter')
        await expect.poll(editor.text).toBe('- [x] Water the plants')

        // Act
        for (const text of ['か', ''])
          await editor.session.send('Input.imeSetComposition', {
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
          })
        await editor.page.keyboard.type('Call Ada')

        // Assert
        await expect.poll(editor.text).toBe('- [x] Water the plants\nCall Ada')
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
          // Arrange
          await editor.write('Water the plants\nLast')
          await editor.select(16)
          await editor.press('Meta+Enter')
          await expect.poll(editor.text).toBe('- [x] Water the plants\nLast')

          // Act
          await Promise.all(texts.map(insert))
          await editor.page.keyboard.type(' more')

          // Assert
          await expect
            .poll(editor.text)
            .toBe(`- [x] Water the plants\n${written}\nLast`)
        },
      )

      test('Backspace right after a dictated text takes its last letter', async () => {
        // Arrange
        await editor.write('Water the plants')
        await editor.press('Meta+Enter')
        await expect.poll(editor.text).toBe('- [x] Water the plants')

        // Act
        await Promise.all([insert('Dictated words'), editor.press('Backspace')])

        // Assert
        await expect
          .poll(editor.text)
          .toBe('- [x] Water the plants\nDictated word')
      })
    })

    // Value: protects=dictation and the emoji panel, which write without a key; fails_when=the caret ends inside the new words; no_claim=macOS itself.
    test('a text that comes without a key begins the next line, and the one after it goes on there', async () => {
      // Arrange
      await editor.write('Pay the rent')
      await editor.press('Meta+Enter')
      await expect.poll(editor.text).toBe('- [x] Pay the rent')

      // Act
      await editor.page.keyboard.insertText('Call the bank')
      await editor.page.keyboard.insertText(' tomorrow')

      // Assert
      expect(await editor.text()).toBe(
        '- [x] Pay the rent\nCall the bank tomorrow',
      )
    })

    /** How far the words of the finished row in {@link NOTE} stand from the left edge. */
    const readWordsLeft = async (): Promise<number> =>
      editor.page.evaluate(() => {
        const mark = document.querySelector('[data-finished-check]')
        return mark ? mark.getBoundingClientRect().right : 0
      })

    // Value: protects=a caret that goes where it goes in every text field, and letters that are typed where somebody sees the caret; fails_when=an arrow key skips a hidden letter, or the caret stands between letters that nobody sees; no_claim=up and down, where the browser counts only the letters that have a width.
    test('the arrow keys go through a mark letter by letter and show it, and hide it behind it', async () => {
      // Arrange
      await editor.write(NOTE)
      await editor.select(10)
      const hidden = await readWordsLeft()

      // Act / Assert
      for (const caret of [9, 8, 7, 6, 5, 4]) {
        await editor.press('ArrowLeft')
        expect(await editor.caret()).toEqual([caret, caret])
        await expect.poll(readWordsLeft).toBeGreaterThan(hidden + 20)
      }
      await editor.press('ArrowLeft')
      expect(await editor.caret()).toEqual([3, 3])
      await expect.poll(readWordsLeft).toBe(hidden)
      for (const caret of [4, 5, 6, 7, 8, 9]) {
        await editor.press('ArrowRight')
        expect(await editor.caret()).toEqual([caret, caret])
        await expect.poll(readWordsLeft).toBeGreaterThan(hidden + 20)
      }
      await editor.press('ArrowRight')
      expect(await editor.caret()).toEqual([10, 10])
      await expect.poll(readWordsLeft).toBe(hidden)
      expect(await editor.text()).toBe(NOTE)
    })

    // Value: protects=a letter for the first word; fails_when=Command+Left, or up and down at the left edge, leave the caret before a mark that nobody sees, so that the letter takes the line its check mark; no_claim=what the letter does there, which is as in 0.35.0.
    test.each([
      ['Command+Left', 12, ['Meta+ArrowLeft'], 4],
      ['the down arrow from the start of the row above', 0, ['ArrowDown'], 4],
      ['the right arrow from the end of the row above', 3, ['ArrowRight'], 4],
      ['Option and the left arrow', 10, ['Alt+ArrowLeft'], 8],
    ])(
      'after %s the mark before the caret is in sight',
      async (_name, from, keys, caret) => {
        // Arrange
        await editor.write(NOTE)
        await editor.select(10)
        const hidden = await readWordsLeft()
        await editor.select(from)

        // Act
        await editor.press(...keys)

        // Assert
        expect(await editor.caret()).toEqual([caret, caret])
        await expect.poll(readWordsLeft).toBeGreaterThan(hidden + 20)
      },
    )

    // Value: protects=a whole line that somebody selected; fails_when=the words move when a selection begins at the start of the line; no_claim=what replaces it.
    test('a selection that takes the whole mark does not show it', async () => {
      // Arrange
      await editor.write(NOTE)
      await editor.select(10)
      const hidden = await readWordsLeft()

      // Act
      await editor.select(4, 14)
      await editor.page.waitForTimeout(100)

      // Assert
      expect(await readWordsLeft()).toBe(hidden)
    })

    // Value: protects=the first key after a click; fails_when=the wait for a double click hides the mark for half a second, and a fast key goes into it unseen; no_claim=none beyond protects.
    test('a key right after a click shows the mark at once', async () => {
      // Arrange
      await editor.write(NOTE)
      await editor.select(10)
      const hidden = await readWordsLeft()
      const { x, y } = (await editor.note.boundingBox())!
      const line = await editor.note.evaluate((field) =>
        Number.parseFloat(getComputedStyle(field).lineHeight),
      )

      // Act
      await editor.page.mouse.click(x + 25, y + 16 + line * 1.5)
      expect(await editor.caret()).toEqual([10, 10])
      await editor.press('ArrowLeft')

      // Assert: the wait for a second click would take 500ms.
      await expect
        .poll(readWordsLeft, { timeout: 300, interval: 20 })
        .toBeGreaterThan(hidden + 20)
    })

    // Value: protects=the word under the pointer; fails_when=the mark hides while the mouse is down or between the presses of a double click, so that the words move and another one is chosen; no_claim=how long a double click may take in System Settings.
    test('words do not move under a pressed mouse when the caret leaves a shown mark', async () => {
      // Arrange
      await editor.write(NOTE)
      await editor.select(10)
      const hidden = await readWordsLeft()
      await editor.press('ArrowLeft')
      await expect.poll(readWordsLeft).toBeGreaterThan(hidden + 20)
      const shown = await readWordsLeft()
      const { y } = (await editor.note.boundingBox())!
      const line = await editor.note.evaluate((field) =>
        Number.parseFloat(getComputedStyle(field).lineHeight),
      )
      const { mouse } = editor.page

      // Act: a drag from the first word into the second one
      await mouse.move(shown + 4, y + 16 + line * 1.5)
      await mouse.down()
      await editor.page.waitForTimeout(100)
      expect(await readWordsLeft()).toBe(shown)
      await mouse.move(shown + 60, y + 16 + line * 1.5, { steps: 5 })
      await editor.page.waitForTimeout(700)

      // Assert: the press lasts longer than a double click, and nothing moved.
      expect(await readWordsLeft()).toBe(shown)
      await mouse.up()
      await expect.poll(readWordsLeft).toBe(hidden)
      const [start, end] = await editor.caret()
      expect(start).toBe(10)
      expect(end).toBeGreaterThan(14)

      // Arrange
      await editor.select(10)
      await editor.press('ArrowLeft')
      await expect.poll(readWordsLeft).toBe(shown)

      // Act
      await mouse.dblclick(shown + 50, y + 16 + line * 1.5)

      // Assert
      const [from, to] = await editor.caret()
      expect(NOTE.slice(from, to).trim()).toBe('the')
      await expect.poll(readWordsLeft).toBe(hidden)
    })

    test('Select All takes the characters that the file has', async () => {
      // Arrange
      await editor.write(NOTE)

      // Act
      await editor.press('Meta+a')

      // Assert
      expect(await editor.page.evaluate(() => getSelection()?.toString())).toBe(
        NOTE,
      )
    })
  },
)
