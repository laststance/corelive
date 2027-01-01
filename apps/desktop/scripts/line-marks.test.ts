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

    // Value: protects=a press that does something, and a caret that only its keys move; fails_when=an arrow key stops between letters that nobody sees, or another key moves the caret out of the start of a row; no_claim=up and down, where the browser counts only the letters that have a width.
    test('the arrow keys step over a mark, and Command+Left still goes before it', async () => {
      // Arrange
      await editor.write(NOTE)

      // Act / Assert
      await editor.select(10)
      await editor.press('ArrowLeft')
      expect(await editor.caret()).toEqual([3, 3])
      await editor.press('ArrowRight')
      expect(await editor.caret()).toEqual([4, 4])
      await editor.press('ArrowRight')
      expect(await editor.caret()).toEqual([11, 11])
      await editor.press('Control+b', 'Control+b')
      expect(await editor.caret()).toEqual([3, 3])
      await editor.select(4)
      await editor.press('Control+f')
      expect(await editor.caret()).toEqual([11, 11])
      await editor.press('Meta+ArrowLeft')
      expect(await editor.caret()).toEqual([4, 4])
      await editor.press('ArrowUp', 'ArrowDown')
      expect(await editor.caret()).toEqual([4, 4])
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
