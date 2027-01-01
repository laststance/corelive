// @vitest-environment node
/**
 * @fileoverview Finished lines and their records, with the keys, selections and undo history of a real Chromium.
 *
 * Value: protects=the record of every line that was done, and each character that somebody wrote or selected;
 * fails_when=a change of the note reaches a record, or a selection means other characters than the selected ones;
 * no_claim=other orders of the same steps, which were compared with 0.34.0 by a random test outside this repository.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { isEditorBuilt, openNotePage, type NotePage } from './openNotePage'

describe.skipIf(!isEditorBuilt)('finished lines in Chromium', () => {
  let editor: NotePage
  beforeAll(async () => {
    editor = await openNotePage()
  }, 60_000)
  afterAll(async () => editor?.close())

  /** Makes the words of each test its own, because they share one history. */
  let count = 0
  const nextWords = (word: string): string => `${word} ${++count}`
  /** How many records have these words. */
  const countRecords = async (words: string): Promise<number> =>
    (await editor.titles()).filter((title) => title === words).length
  /** Waits until the note is saved as it stands. */
  const waitForSave = async (): Promise<void> =>
    expect
      .poll(async () => (await editor.rows()).map((row) => row.text).join('\n'))
      .toBe(await editor.text())
  /** Whether each row belongs to a record. */
  const tiedRows = async (): Promise<boolean[]> =>
    (await editor.rows()).map(({ completionId }) => Boolean(completionId))
  /** Presses Undo in Details for the line that stands there at this place, and goes back to the note. */
  const undoInDetails = async (place: number): Promise<void> => {
    const { page } = editor
    await page.getByRole('button', { name: 'Details', exact: true }).click()
    const button = page
      .getByRole('region', { name: 'Details' })
      .getByRole('button', { name: 'Undo', exact: true })
      .nth(place)
    await button.click()
    await page.getByText(/is open again in/).waitFor()
  }
  const closeDetails = async (): Promise<void> => {
    const { page, note } = editor
    await page.getByRole('button', { name: 'Back to note' }).click()
    await note.waitFor()
  }
  const check = (words: string) =>
    editor.page.getByRole('button', { name: `Open the line again: ${words}` })

  describe('the record of a finished line keeps its words', () => {
    test('when the whole note is replaced by new writing', async () => {
      // Arrange
      const tea = nextWords('Tea')
      await editor.write(tea)
      await editor.finish(tea)

      // Act
      await editor.press('Meta+a', 'X')
      await waitForSave()

      // Assert
      expect(await editor.text()).toBe('X')
      expect(await countRecords(tea)).toBe(1)
    })

    test('when an agent reads the note while somebody deletes the words', async () => {
      // Arrange
      const run = nextWords('Run')
      await editor.write(run)
      await editor.finish(run)
      await editor.press('Backspace', 'Backspace')

      // Act: before it answers an agent, the app asks the note for everything that is not saved yet.
      await editor.page.evaluate(async () =>
        window.liveEditorAPI!.window.close(),
      )
      await editor.control({ shown: true })
      await editor.press('Backspace')
      await waitForSave()

      // Assert
      expect(await countRecords(run)).toBe(1)
    })

    test('when the line was corrected, split, and both were taken back', async () => {
      // Arrange
      const tea = nextWords('Tea')
      await editor.write(`${tea}\nLater`)
      await editor.finish(tea)

      // Act
      await editor.select(6, 6 + tea.length)
      await editor.page.keyboard.insertText('Coffee')
      await editor.press('ArrowDown')
      await waitForSave()
      await editor.select(9)
      await editor.press('Enter', 'Meta+z', 'Meta+z')
      await waitForSave()

      // Assert
      expect(await editor.text()).toBe(`- [x] ${tea}\nLater`)
      expect(await countRecords(tea)).toBe(1)
    })

    test('when an agent gives the line other words', async () => {
      // Arrange
      const tea = nextWords('Tea')
      await editor.write(tea)
      await editor.finish(tea)

      // Act
      await editor.changeByAgent((rows) =>
        rows.map((row) => ({ ...row, text: '- [x] Coffee' })),
      )
      expect(await countRecords(tea)).toBe(1)
      await undoInDetails(0)
      await closeDetails()

      // Assert
      expect(await editor.text()).toBe(`${tea}\n- [x] Coffee`)
    })

    // Value: protects=the finished line in a full note; fails_when=the next thing joins it and changes what was done; no_claim=the letter that has no room, which went away in 0.34.0 too.
    test('when the note has room for one letter only', async () => {
      // Arrange
      const tea = nextWords('Tea')
      const limit = await editor.note.evaluate(
        (field: HTMLTextAreaElement) => field.maxLength,
      )
      // Short rows, because the browser needs seconds to lay out one of this length.
      const rows = `${'x'.repeat(99)}\n`.repeat(limit / 100)
      const above = rows.slice(0, limit - 1 - `\n- [x] ${tea}`.length)
      await editor.write(`${above}\n${tea}`)
      await editor.finish(tea)

      // Act
      await editor.press('X')
      await waitForSave()

      // Assert
      expect((await editor.text()).slice(above.length)).toBe(`\n- [x] ${tea}\n`)
      expect(await countRecords(tea)).toBe(1)
      await editor.write('')
    }, 30_000)
  })

  describe('a finished line stays tied to its record', () => {
    // Value: protects=Undo for two equal lines; fails_when=Command+Z of the browser comes without its place, and Undo adds a third line; no_claim=lines that somebody dragged.
    test('after a cut beside it was taken back', async () => {
      // Arrange
      const same = nextWords('A')
      await editor.write(`${same}\n${same}\nBx`)
      await editor.finish(same)
      await editor.finish(same)
      const end = (await editor.text()).length
      await editor.select(end - 1, end)

      // Act
      await editor.press('Meta+x', 'Meta+z')
      await waitForSave()
      await undoInDetails(1)
      await closeDetails()

      // Assert
      expect(await editor.text()).toBe(`${same}\n- [x] ${same}\nBx`)
    })

    test.each<[what: string, note: string, act: () => Promise<void>]>([
      [
        'Return behind it and Backspace',
        '%',
        async (): Promise<void> => editor.press('Enter', 'Backspace'),
      ],
      [
        'deleting the empty row above it',
        '\n%',
        async (): Promise<void> => {
          await editor.select(0)
          await editor.press('Delete')
        },
      ],
    ])('after %s, and its check mark opens it', async (_what, note, act) => {
      // Arrange
      const words = nextWords('Pay the rent')
      await editor.write(note.replace('%', words))
      await editor.finish(words)

      // Act
      await act()
      // Two quick clicks at one place are one press, and the check mark of the last test was here.
      await editor.page.waitForTimeout(500)
      await check(words).click()

      // Assert
      await expect.poll(editor.text).toBe(words)
      expect(await countRecords(words)).toBe(0)
    })
  })

  // Value: protects=the line above, and the record; fails_when=Backspace before the first word leaves a part of the mark or the record, or asks twice and shows an error; no_claim=a key that is held longer than the answer takes, which then joins the rows as in any text.
  test('Backspace before the first word opens the line as Undo does, also when it comes twice before the answer', async () => {
    // Arrange
    const words = nextWords('Pay the rent')
    await editor.write(`Above\n${words}`)
    await editor.finish(words)
    await editor.select(12)
    await editor.control({ delay: 300 })

    // Act
    await editor.press('Backspace', 'Backspace')
    await editor.page.getByText('The line is open again.').waitFor()
    await editor.control({ delay: 0 })

    // Assert
    expect(await editor.text()).toBe(`Above\n${words}`)
    expect(await countRecords(words)).toBe(0)

    // Act
    await editor.press('Meta+Shift+z')

    // Assert
    await expect.poll(editor.text).toBe(`Above\n- [x] ${words}`)
    expect(await countRecords(words)).toBe(1)
  })

  // Value: protects=the record of every line; fails_when=a line that was split, deleted or cut opens another record because its words look right, or its check mark can be pressed and does nothing; no_claim=that it gets its record back, which 0.34.0 did not do either.
  test.each<[what: string, note: string, act: () => Promise<void>]>([
    [
      'Return inside it and Backspace',
      '%',
      async (): Promise<void> =>
        editor.press('Alt+ArrowLeft', 'Enter', 'Backspace'),
    ],
    [
      'deleting it and Command+Z',
      'Above\n%',
      async (): Promise<void> => {
        await editor.select(6, (await editor.text()).length)
        await editor.press('Backspace', 'Meta+z')
      },
    ],
    [
      'cutting it and pasting it lower',
      '%\nBelow\n',
      async (): Promise<void> => {
        await editor.select(0, (await editor.text()).indexOf('\n') + 1)
        await editor.press('Meta+x', 'Meta+ArrowDown', 'Meta+v')
      },
    ],
  ])(
    'after %s, the check mark of a line is only a picture, and Details keeps the line',
    async (_what, note, act) => {
      // Arrange
      const words = nextWords('Pay the rent')
      await editor.write(note.replace('%', words))
      await editor.finish(words)
      expect(await check(words).count()).toBe(1)

      // Act
      await act()
      await waitForSave()

      // Assert
      expect(await editor.text()).toContain(`- [x] ${words}`)
      expect(await check(words).count()).toBe(0)
      expect(await countRecords(words)).toBe(1)
    },
  )

  describe('a selection means its own characters', () => {
    test.each<
      [
        what: string,
        note: string,
        range: [number, number],
        key: string,
        result: string,
      ]
    >([
      [
        'Backspace with a part of an indentation selected',
        'A\n  - [ ] B',
        [0, 3],
        'Backspace',
        ' - [ ] B',
      ],
      [
        'a letter for the row above a finished line',
        'One\n- [x] Water the plants\nLast',
        [0, 4],
        'X',
        'X- [x] Water the plants\nLast',
      ],
      [
        'Delete at the end of the row above a finished line',
        'One\n- [x] Water the plants\nLast',
        [3, 3],
        'Delete',
        'One- [x] Water the plants\nLast',
      ],
      [
        'Delete at the end of the row above an indented line',
        'One\n  - [x] Two',
        [3, 3],
        'Delete',
        'One  - [x] Two',
      ],
    ])('%s', async (_what, note, [start, end], key, result) => {
      // Arrange
      await editor.write(note)
      await editor.select(start, end)

      // Act
      await editor.press(key)

      // Assert
      expect(await editor.text()).toBe(result)
    })

    test('Shift and the left arrow choose one character more, also of a hidden mark', async () => {
      // Arrange
      await editor.write('One\n- [x] Two')
      await editor.select(11)

      // Act
      await editor.press('Shift+ArrowLeft', 'Shift+ArrowLeft')

      // Assert
      expect(await editor.caret()).toEqual([9, 11])
    })

    // Value: protects=words that somebody is about to replace; fails_when=an agent writes the same words behind them and the selection jumps there; no_claim=a row that the agent deletes.
    test('a selection stays where it is when an agent writes behind it', async () => {
      // Arrange
      await editor.write('abc')
      await waitForSave()
      await editor.select(1, 2)

      // Act
      await editor.changeByAgent((rows) =>
        rows.map((row) => ({ ...row, text: 'abc-abc!' })),
      )
      await editor.press('X')

      // Assert
      expect(await editor.text()).toBe('aXc-abc!')
    })

    // Value: protects=the mark of a line; fails_when=an agent takes the row with the caret away, and the next letter lands before the hidden mark of the row below; no_claim=text that no key writes.
    test('a caret that an agent leaves before a hidden mark writes behind it', async () => {
      // Arrange
      await editor.write('One\n- [x] Two\nLast')
      await waitForSave()

      // Act
      await editor.changeByAgent((rows) => rows.slice(0, 2))
      await editor.page.keyboard.type('X')

      // Assert
      expect(await editor.text()).toBe('One\n- [x] XTwo')
    })
  })

  // Value: protects=a fast writer; fails_when=letters typed while the finish is being saved go away, or make a note that cannot be saved; no_claim=that they begin a new line, which they do only after the answer.
  test('letters that come before the answer to Command+Return stay and are saved, also in a full note', async () => {
    // Arrange
    const tea = nextWords('Tea')
    const limit = await editor.note.evaluate(
      (field: HTMLTextAreaElement) => field.maxLength,
    )
    const rows = `${'x'.repeat(99)}\n`.repeat(limit / 100)
    const above = rows.slice(0, limit - 2 - `\n${tea}`.length)
    await editor.write(`${above}\n${tea}`)
    await waitForSave()
    await editor.control({ delay: 400 })

    // Act
    await editor.press('Meta+Enter', 'X')
    await editor.page.waitForTimeout(600)
    await editor.control({ delay: 0 })
    await waitForSave()

    // Assert
    expect((await editor.text()).slice(above.length)).toBe(`\n${tea}X`)
    await editor.write('')
  }, 30_000)

  // Value: protects=every space that somebody types; fails_when=a Japanese space behind a finished line goes away or becomes a line break; no_claim=the space bar right after a finish, where the new line stands for the space.
  test('a Japanese space is a letter', async () => {
    // Arrange
    await editor.write('B\n- [x] Tea')
    await editor.select(1)
    await editor.press('!')
    await editor.select(12)

    // Act
    await editor.page.keyboard.insertText('\u3000')

    // Assert
    expect(await editor.text()).toBe('B!\n- [x] Tea\u3000')

    // Arrange
    const tea = nextWords('Tea')
    await editor.write(tea)
    await editor.finish(tea)

    // Act
    await editor.page.keyboard.insertText('\u3000')

    // Assert
    expect(await editor.text()).toBe(`- [x] ${tea}\n\u3000`)
  })

  describe('Command+Z', () => {
    // Value: protects=the words and the finish of a line; fails_when=Command+Z writes words from before a finish into the note, or Shift+Command+Z finishes nothing; no_claim=other orders of these keys.
    test('opens the line that was just finished, and with Shift finishes it again', async () => {
      // Arrange
      const words = nextWords('Water the plants')
      await editor.write(words)
      await editor.finish(words)

      // Act: the second press has nothing left to take back.
      await editor.press('Meta+z', 'Meta+z')

      // Assert
      await expect.poll(editor.text).toBe(words)

      // Act
      await editor.press('Meta+Shift+z')

      // Assert
      await expect.poll(editor.text).toBe(`- [x] ${words}`)
    })

    // Value: protects=one step for one thing that was typed; fails_when=something leaves the page after the first letter, which ends the step of the browser there, so that a letter stays behind; no_claim=the last row of a note, where Chromium itself ends the step.
    test('takes back all of the next thing that was typed after a finish', async () => {
      // Arrange
      const words = nextWords('Water the plants')
      await editor.write(`${words}\nLast`)
      await editor.finish(words)

      // Act
      await editor.page.keyboard.type('Call Ada', { delay: 40 })
      await editor.press('Meta+z')

      // Assert
      await expect.poll(editor.text).toBe(`- [x] ${words}\nLast`)
    })

    test('takes back all letters that were typed into a finished line', async () => {
      // Arrange
      const words = nextWords('Call dentist')
      await editor.write(words)
      await editor.finish(words)
      await editor.select(11)

      // Act
      await editor.page.keyboard.type('the ', { delay: 40 })
      await editor.press('Meta+z')

      // Assert
      await expect.poll(editor.text).toBe(`- [x] ${words}`)
    })

    // Value: protects=the lines of a writer who presses Command+Z out of habit in Details; fails_when=the key finishes the line there and Shift+Command+Z finishes its neighbor too; no_claim=the buttons of Details.
    test('does nothing in Details, so that one record stays one record', async () => {
      // Arrange
      const tea = nextWords('Tea')
      await editor.write(`${tea}\n${tea}`)
      await editor.press('Meta+Enter')
      await expect.poll(editor.text).toBe(`${tea}\n- [x] ${tea}`)

      // Act
      await undoInDetails(0)
      await editor.press('Meta+z')
      await editor.page.waitForTimeout(300)
      await closeDetails()
      await editor.press('Meta+Shift+z')

      // Assert
      await expect.poll(editor.text).toBe(`${tea}\n- [x] ${tea}`)
      expect(await countRecords(tea)).toBe(1)
    })

    // Value: protects=what an agent did; fails_when=Command+Z puts the records of two equal lines back to where they were before the agent; no_claim=that these lines keep a record.
    test('for typing leaves the order of an agent alone', async () => {
      // Arrange
      const words = nextWords('Same')
      await editor.write(`${words}\n${words}\nB`)
      await editor.finish(words)
      await editor.finish(words)
      await editor.select((await editor.text()).length)
      await editor.page.keyboard.type('!')
      await waitForSave()
      expect(await tiedRows()).toEqual([true, true, false])
      const [first, second] = await editor.rows()

      // Act
      await editor.changeByAgent(([above, below, last]) => [
        below!,
        above!,
        last!,
      ])
      await editor.press('Meta+z')
      await waitForSave()

      // Assert
      expect(await editor.text()).toMatch(/\nB$/)
      const [above, below] = await editor.rows()
      expect(above?.completionId).not.toBe(first?.completionId)
      expect(below?.completionId).not.toBe(second?.completionId)
    })
  })
})
