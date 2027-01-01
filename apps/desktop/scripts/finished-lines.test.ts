// @vitest-environment node
/**
 * @fileoverview Finished lines and their records, with the keys, selections and undo history of a real Chromium.
 *
 * Value: protects=the record of every line that was done, and each character that somebody wrote or selected;
 * fails_when=a change of the note or a click on a check mark reaches a record, or a key, a text or a selection means other characters
 * than in 0.35.0; no_claim=other orders of the same steps, which a random test outside this repository compared with 0.35.0.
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
      .poll(
        async () => (await editor.rows()).map((row) => row.text).join('\n'),
        // A save takes longer while other tests use the Mac.
        { timeout: 5000 },
      )
      .toBe(await editor.text())
  /** Whether each row belongs to a record. */
  const tiedRows = async (): Promise<boolean[]> =>
    (await editor.rows()).map(({ completionId }) => Boolean(completionId))
  /** The record that each row belongs to. */
  const readRecordIds = async (): Promise<(string | undefined)[]> =>
    (await editor.rows()).map(({ completionId }) => completionId)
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
  /** Presses the mouse on the mark at the start of a row, counted from 0, and does something before it comes up. */
  const pressMark = async (
    row: number,
    meanwhile = async (): Promise<void> => undefined,
  ): Promise<void> => {
    const { x, y } = (await editor.note.boundingBox())!
    const height = await editor.note.evaluate((field) =>
      Number.parseFloat(getComputedStyle(field).lineHeight),
    )
    await editor.page.mouse.move(x + 32, y + 16 + height * (row + 0.5))
    await editor.page.mouse.down()
    await meanwhile()
    await editor.page.mouse.up()
  }
  /** What the history says about every line: its words, its time and its category. */
  const readRecords = async (): Promise<unknown[]> =>
    editor.page.evaluate(async () => {
      const { workspace } = window.liveEditorAPI!
      const { generation } = await workspace!.snapshot()
      const history = await workspace!.undoHistory(generation, 0, 100, '')
      return history.completions.map(
        ({ id, title, completedAt, categoryId }) => [
          id,
          title,
          completedAt,
          categoryId,
        ],
      )
    })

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

    // Value: protects=words that go where somebody sees the caret; fails_when=left and right from the first word end before its mark, and the mark ends up inside the line; no_claim=what Details does with new words, which is nothing.
    test('when somebody goes left and right before the first word, and writes there', async () => {
      // Arrange
      const tea = nextWords('Tea')
      await editor.write(`One\n${tea}`)
      await editor.finish(tea)
      await editor.select(10)

      // Act
      await editor.press('ArrowLeft', 'ArrowRight')
      expect(await editor.caret()).toEqual([10, 10])
      await editor.paste('Ice ')
      await editor.press('Meta+Enter')
      await editor.page.getByText('This line is finished already.').waitFor()
      await waitForSave()

      // Assert
      expect(await editor.text()).toBe(`One\n- [x] Ice ${tea}`)
      expect(await countRecords(tea)).toBe(1)
      expect(await countRecords(`Ice ${tea}`)).toBe(0)
      expect(await countRecords(`Ice - [x] ${tea}`)).toBe(0)
    })

    // Value: protects=the finished line in a full note, and its record; fails_when=the next letter goes into it, or a line break takes the last place without the letter, as in 0.36.0; no_claim=the letter, for which there is no room with its line break.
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
      expect((await editor.text()).slice(above.length)).toBe(`\n- [x] ${tea}`)
      expect((await tiedRows()).at(-1)).toBe(true)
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

    // Value: protects=finished lines that somebody only selected; fails_when=Undo or Redo of a letter elsewhere counts every selected line as rewritten, so that Undo in Details cannot open it any more; no_claim=the Edit menu, and two selected lines with the same words.
    test.each<
      [
        what: string,
        key: string,
        choose: () => Promise<void>,
        before: string,
        after: string,
      ]
    >([
      [
        'Command+Z with the whole note selected',
        'Meta+z',
        async (): Promise<void> => editor.press('Meta+a'),
        'First\n- [x] Tea\n- [x] Milk\nB',
        'First\n- [x] Tea\n- [x] Milk\nBx',
      ],
      [
        'Shift+Command+Z with the whole note selected',
        'Meta+Shift+z',
        async (): Promise<void> => editor.press('Meta+a'),
        'First\n- [x] Tea\n- [x] Milk\nBx',
        'First\n- [x] Tea\n- [x] Milk\nB',
      ],
      [
        'Command+Z with two finished lines selected',
        'Meta+z',
        // From between the letters of "Tea" to the end
        async (): Promise<void> => editor.select(13, 28),
        'First\n- [x] Tea\n- [x] Milk\nB',
        'First\n- [x] Tea\n- [x] Milk\nBx',
      ],
      [
        'Shift+Command+Z with two finished lines selected',
        'Meta+Shift+z',
        async (): Promise<void> => editor.select(13, 29),
        'First\n- [x] Tea\n- [x] Milk\nBx',
        'First\n- [x] Tea\n- [x] Milk\nB',
      ],
    ])(
      'after %s, which changes another line',
      async (_what, key, choose, before, after) => {
        // Arrange
        await editor.write('First\nTea\nMilk\nBx')
        await editor.finish('Tea')
        await editor.finish('Milk')
        await waitForSave()
        const records = await readRecords()
        const recordIds = await readRecordIds()
        await editor.select(28, 29)
        await editor.press('Meta+x')
        if (key === 'Meta+Shift+z') await editor.press('Meta+z')
        await waitForSave()
        expect(await editor.text()).toBe(before)

        // Act
        await choose()
        await editor.press(key)
        await waitForSave()

        // Assert
        expect(await editor.text()).toBe(after)
        expect(await tiedRows()).toEqual([false, true, true, false])
        expect(await readRecordIds()).toEqual(recordIds)
        expect(await readRecords()).toEqual(records)
      },
    )

    // Value: protects=two equal finished lines beside the change; fails_when=Shift+Command+Z comes without its place, which alone tells equal lines apart; no_claim=equal lines that are selected.
    test('after two rows below were cut, brought back with Command+Z and cut again with Shift+Command+Z', async () => {
      // Arrange
      await editor.write('Run\nRun\nB\nCC\nDD')
      await editor.finish('Run')
      await editor.finish('Run')
      await waitForSave()
      const recordIds = await readRecordIds()
      await editor.select(22, 27)

      // Act
      await editor.press('Meta+x', 'Meta+z')
      expect(await editor.text()).toBe('- [x] Run\n- [x] Run\nB\nCC\nDD')
      // So that the rows read below are those after Redo, and not those of the first cut.
      await waitForSave()
      await editor.press('Meta+Shift+z')
      await waitForSave()

      // Assert
      expect(await editor.text()).toBe('- [x] Run\n- [x] Run\nB\n')
      expect(await tiedRows()).toEqual([true, true, false, false])
      expect((await readRecordIds()).slice(0, 2)).toEqual(recordIds.slice(0, 2))
    })

    // Value: protects=a line that Undo brings back; fails_when=it counts as the line with the same words that it replaces, and the finish of that one marks it; no_claim=an agent that finishes the other line.
    test('and a line that Command+Z brings back gets no mark from another one that is still being finished', async () => {
      // Arrange
      await editor.write('Home\nSwim')
      await editor.press('Meta+a')
      await editor.paste('Work\nSwim')
      await waitForSave()

      // Act
      await editor.control({ delay: 1500 })
      await editor.press('Meta+a', 'Meta+Enter', 'Meta+a', 'Meta+z')
      await editor.control({ delay: 0 })
      // The answer for "Work" comes, and the finish goes on to the next line that is still there.
      await editor.page.waitForTimeout(2500)
      await waitForSave()

      // Assert
      expect(await countRecords('Work')).toBe(1)
      expect(await editor.text()).toBe('Home\nSwim')
      expect(await countRecords('Swim')).toBe(0)
    }, 15_000)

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
      [
        'pasting a row at its start',
        '%',
        async (): Promise<void> => {
          await editor.press('Meta+ArrowLeft')
          await editor.paste('Call\n')
          await editor.press('ArrowDown')
        },
      ],
      [
        'going right and left at its start, and pasting a row there',
        '%',
        async (): Promise<void> => {
          await editor.press('Meta+ArrowLeft', 'ArrowRight', 'ArrowLeft')
          expect(await editor.caret()).toEqual([0, 0])
          await editor.paste('Call\n')
          await editor.press('ArrowDown')
        },
      ],
    ])(
      'after %s, and Command+Return there finishes nothing twice',
      async (_what, note, act) => {
        // Arrange
        const words = nextWords('Pay the rent')
        await editor.write(note.replace('%', words))
        await editor.finish(words)

        // Act
        await act()
        await editor.press('Meta+Enter')
        await editor.page.getByText('This line is finished already.').waitFor()
        await waitForSave()

        // Assert
        expect((await editor.text()).endsWith(`- [x] ${words}`)).toBe(true)
        expect((await tiedRows()).at(-1)).toBe(true)
        expect(await countRecords(words)).toBe(1)
      },
    )
  })

  // Value: protects=the words of a finished line that somebody corrected, and those of its record; fails_when=Undo adds the old words beside the corrected line, or opens another line in their place; no_claim=where a correction ends and another line starts, which isCorrection.test.ts has.
  describe('Undo in Details, after the words of a finished line were changed in the note', () => {
    /** Finishes a line between two others, writes on below it, and comes back behind its words.
     * Right after a finish, the next letter there would start a new line. */
    const finishAndComeBack = async (words: string): Promise<void> => {
      await editor.write(`One\n${words}\nLas`)
      await editor.finish(words)
      await editor.select(`One\n- [x] ${words}\nLas`.length)
      await editor.press('t')
      await editor.select(`One\n- [x] ${words}`.length)
    }

    test('opens the corrected line in its place, and "Finish again" gives it its old time', async () => {
      // Arrange
      await finishAndComeBack('Email the landlort')
      const before = (await readRecords())[0] as unknown[]
      await editor.press('Backspace', 'd')
      await waitForSave()
      expect(await countRecords('Email the landlort')).toBe(1)

      // Act
      await undoInDetails(0)

      // Assert
      // Details covers the note, so this reads what is saved.
      expect((await editor.rows()).map(({ text }) => text)).toEqual([
        'One',
        'Email the landlord',
        'Last',
      ])
      await editor.page
        .getByText(
          '“Email the landlord” is open again in General. You finished it as “Email the landlort”.',
        )
        .waitFor()

      // Act
      await editor.page.getByRole('button', { name: 'Finish again' }).click()
      await editor.page
        .getByText('Finished again, with its old time.')
        .waitFor()
      await closeDetails()

      // Assert
      expect(await editor.text()).toBe('One\n- [x] Email the landlord\nLast')
      const after = (await readRecords())[0] as unknown[]
      expect(after.slice(1)).toEqual(['Email the landlord', ...before.slice(2)])
      expect(await countRecords('Email the landlort')).toBe(0)
    })

    test.each([
      ['Backspace', ['Backspace']],
      ['Command+Z', ['Meta+z']],
      ['Command+Z while the whole note is selected', ['Meta+a', 'Meta+z']],
    ])(
      'opens the line after a letter was typed there and taken back with %s',
      async (_what, keys) => {
        // Arrange
        await finishAndComeBack('Call Ada')
        await editor.press('x')
        await waitForSave()
        await editor.press(...keys)
        await waitForSave()
        expect(await editor.text()).toBe('One\n- [x] Call Ada\nLast')

        // Act
        await undoInDetails(0)
        await closeDetails()

        // Assert
        expect(await editor.text()).toBe('One\nCall Ada\nLast')
      },
    )

    test('opens each of two lines that had the same words, when one of them is corrected', async () => {
      // Arrange
      await editor.write('Water the rose\nWater the rose\nLas')
      await editor.finish('Water the rose')
      await editor.finish('Water the rose')
      await editor.select((await editor.text()).length)
      await editor.press('t')
      await editor.select('- [x] Water the rose\n- [x] Water the rose'.length)
      await editor.press('x', 'Backspace', 's')
      await waitForSave()

      // Act: the lower one was finished last, so it is the first one in the list.
      await undoInDetails(0)
      await closeDetails()
      await expect
        .poll(editor.text, { timeout: 5000 })
        .toBe('- [x] Water the rose\nWater the roses\nLast')
      await undoInDetails(0)
      await closeDetails()

      // Assert
      await expect
        .poll(editor.text, { timeout: 5000 })
        .toBe('Water the rose\nWater the roses\nLast')
    })

    test.each<[what: string, now: string, act: () => Promise<void>]>([
      [
        'replaced by others as a whole',
        'Coffee',
        async (): Promise<void> => {
          await editor.select(10, 13)
          await editor.page.keyboard.insertText('Coffee')
        },
      ],
      [
        'deleted but for one letter, and written anew',
        'Toast',
        async (): Promise<void> =>
          editor.press('Backspace', 'Backspace', 'o', 'a', 's', 't'),
      ],
      [
        'deleted after others were written behind them, and after a restart',
        'Coffee',
        async (): Promise<void> => {
          await editor.page.keyboard.insertText('Coffee')
          await waitForSave()
          await editor.page.reload()
          await editor.note.waitFor()
          await editor.select(10, 13)
          await editor.press('Backspace')
        },
      ],
      [
        'replaced together with their mark',
        'Teapot',
        async (): Promise<void> => {
          await editor.select(4, 13)
          await editor.paste('- [x] Teapot')
        },
      ],
      [
        'changed together with the line break behind them',
        'Tea!',
        async (): Promise<void> => {
          await editor.select(13, 14)
          await editor.paste('!\n')
        },
      ],
    ])(
      'writes the finished words beside them when they were %s',
      async (_what, now, act) => {
        // Arrange
        await finishAndComeBack('Tea')

        // Act
        await act()
        await waitForSave()
        expect(await editor.text()).toBe(`One\n- [x] ${now}\nLast`)
        await undoInDetails(0)
        await closeDetails()

        // Assert
        expect(await editor.text()).toBe(`One\nTea\n- [x] ${now}\nLast`)
        expect((await tiedRows()).some(Boolean)).toBe(false)
      },
    )
  })

  // Value: protects=what was done and when; fails_when=a click on a check mark or a box does more than place the caret, so that it reaches a record; no_claim=where the caret stands then, which the random comparison with 0.35.0 covers.
  describe('a click on a check mark changes no line and no record', () => {
    test('at a finished line, also when an agent changes the order meanwhile', async () => {
      // Arrange
      const [above, below] = [nextWords('A'), nextWords('B')]
      await editor.write(`${above}\n${below}`)
      await editor.finish(above)
      await editor.finish(below)
      const before = await readRecords()

      // Act
      await pressMark(0, async () =>
        editor.changeByAgent(([first, second]) => [second!, first!]),
      )
      await editor.page.waitForTimeout(300)

      // Assert
      expect(await editor.text()).toBe(`- [x] ${below}\n- [x] ${above}`)
      expect(await readRecords()).toEqual(before)
    })

    test('after an agent corrected the time and the category', async () => {
      // Arrange
      const run = nextWords('Run')
      await editor.write(run)
      await editor.finish(run)
      await editor.command(({ completions, categories, commandId }) => ({
        type: 'moveCompletion',
        commandId,
        completionId: completions[0]!.id,
        categoryId: categories[1]!.id,
      }))
      await editor.command(({ completions, commandId }) => ({
        type: 'correctTime',
        commandId,
        completionId: completions[0]!.id,
        completedAt: completions[0]!.completedAt - 3_600_000,
      }))
      const before = await readRecords()

      // Act
      await pressMark(0)
      await editor.page.waitForTimeout(300)
      await editor.press('Meta+Shift+z')
      await editor.page.waitForTimeout(300)

      // Assert
      expect(await editor.text()).toBe(`- [x] ${run}`)
      expect(await readRecords()).toEqual(before)
    })

    test('with letters that follow before a late answer', async () => {
      // Arrange
      const run = nextWords('Run')
      await editor.write(run)
      await editor.finish(run)
      const before = await readRecords()
      await editor.control({ delay: 300 })

      // Act
      await pressMark(0)
      await editor.page.keyboard.type('Re')
      await editor.page.waitForTimeout(500)
      await editor.control({ delay: 0 })
      await waitForSave()

      // Assert
      expect(await editor.text()).toBe(`- [x] Re${run}`)
      expect(await readRecords()).toEqual(before)
    })

    test('at the box of an open line', async () => {
      // Arrange
      await editor.write('- [ ] Buy milk')
      const before = await readRecords()

      // Act
      await pressMark(0)
      await editor.page.waitForTimeout(300)

      // Assert
      expect(await editor.text()).toBe('- [ ] Buy milk')
      expect(await readRecords()).toEqual(before)
    })
  })

  // Value: protects=a line beside the selected one; fails_when=the line below the note offers to open a finished line, whatever is selected; no_claim=Undo for the line that was just finished.
  test('the line below the note offers nothing for a finished line that is selected', async () => {
    // Arrange: after more than six finished lines no hint stands there.
    const words = Array.from({ length: 7 }, () => nextWords('Done'))
    await editor.write(words.join('\n'))
    await editor.page.keyboard.press('Meta+a')
    await editor.press('Meta+Enter')
    await expect
      .poll(async () => (await tiedRows()).every(Boolean), { timeout: 5000 })
      .toBe(true)

    // Act
    await editor.select(0, `- [x] ${words[0]}\n`.length)
    await editor.page
      .getByLabel('Writing status')
      .getByText('Saved on this Mac')
      .waitFor({ timeout: 15_000 })

    // Assert
    expect(
      await editor.page.locator('footer').getByRole('button').count(),
    ).toBe(0)
  }, 30_000)

  // Value: protects=the record of a line from the last start; fails_when=Backspace at the very start of a note opens the line there; no_claim=Backspace behind the mark, which takes one letter as everywhere.
  test('Backspace at the start of a note does nothing, also after a restart', async () => {
    // Arrange
    const run = nextWords('Run')
    await editor.write(run)
    await editor.finish(run)
    await editor.press('Meta+ArrowLeft')
    await waitForSave()
    await editor.page.reload()
    await editor.note.waitFor()

    // Act
    await editor.press('Meta+ArrowUp', 'Backspace', 'Backspace')
    await editor.page.waitForTimeout(300)

    // Assert
    expect(await editor.text()).toBe(`- [x] ${run}`)
    expect(await countRecords(run)).toBe(1)
  })

  // Value: protects=words that are selected in the note that somebody leaves; fails_when=the focus goes back to that note before the other one is open, and the next letter replaces them; no_claim=where that letter goes.
  test('letters that come before another category is open change nothing in the old note', async () => {
    // Arrange
    await editor.write('Keep!')
    await waitForSave()
    await editor.select(0, 5)
    await editor.control({ delay: 600 })
    const { page } = editor

    // Act
    await page.getByRole('combobox', { name: /Writing category/ }).click()
    await page.getByRole('option', { name: 'Home' }).click()
    await page.waitForTimeout(250)
    await page.keyboard.type('X')
    await page.waitForTimeout(900)
    await editor.control({ delay: 0 })
    await page.getByRole('combobox', { name: 'Writing category: Home' }).click()
    await page.getByRole('option', { name: 'General' }).click()

    // Assert
    await expect.poll(editor.text).toBe('Keep!')
  })

  // Value: protects=the record of every line; fails_when=a line that was split, deleted or cut opens another record because its words look right; no_claim=that it gets its record back, which 0.34.0 did not do either.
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
    'after %s, a line has no record in the note any more, and Details keeps it',
    async (_what, note, act) => {
      // Arrange
      const words = nextWords('Pay the rent')
      await editor.write(note.replace('%', words))
      await editor.finish(words)
      expect(await tiedRows()).toContain(true)

      // Act
      await act()

      // Assert
      await expect.poll(tiedRows).not.toContain(true)
      expect(await editor.text()).toContain(`- [x] ${words}`)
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

    test('Shift and the left arrow choose one character more, also of a mark', async () => {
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
  })

  // Value: protects=the next thing of a fast writer; fails_when=its letters come before the answer and join the line that is being finished, whose mark then goes away; no_claim=a caret inside the line, where letters stay in it.
  test.each([0, 50, 400])(
    'letters that come before the answer to Command+Return begin the next line, with %i ms until the answer',
    async (delay) => {
      // Arrange
      const words = nextWords('Water the plants')
      await editor.write(words)
      await waitForSave()
      await editor.control({ delay })

      // Act
      await editor.press('Meta+Enter')
      await editor.page.keyboard.type('Call the dentist')

      // Assert
      await expect.poll(editor.text).toBe(`- [x] ${words}\nCall the dentist`)
      await editor.control({ delay: 0 })
      await waitForSave()
      expect(await tiedRows()).toEqual([true, false])
      expect(await countRecords(words)).toBe(1)
    },
  )

  // Value: protects=the order of dictated letters; fails_when=the mark comes before the caret is set right behind the text, and the next letter lands inside it; no_claim=a line of its own, which a dictated text gets only after the answer, as in 0.36.0.
  test('a dictated text that comes before the answer to Command+Return stays whole, and typing goes on behind it', async () => {
    // Arrange
    const words = nextWords('Tea')
    await editor.write(words)
    await waitForSave()
    await editor.control({ delay: 200 })

    // Act
    await editor.press('Meta+Enter')
    await editor.session.send('Input.insertText', { text: 'AB' })
    await editor.page.waitForTimeout(500)
    await editor.press('C')

    // Assert
    expect(await editor.text()).toBe(`${words}ABC`)
    await editor.control({ delay: 0 })
    await waitForSave()
    expect(await countRecords(words)).toBe(1)
  })

  // Value: protects=a word of an input method that is open while the line above it is finished; fails_when=the mark is written into the note at once, and Chromium ends the word in the middle; no_claim=the input methods of macOS.
  test('a Japanese word that is begun before the answer to Command+Return is whole on the next line', async () => {
    // Arrange
    const words = nextWords('Tea')
    await editor.write(words)
    await waitForSave()
    await editor.control({ delay: 200 })
    const { session, page } = editor

    // Act
    await editor.press('Meta+Enter')
    for (const text of ['ｋ', 'か', 'かｗ', 'かわ', '川']) {
      await session.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
      await page.waitForTimeout(80)
    }
    await session.send('Input.insertText', { text: '川' })

    // Assert
    await expect.poll(editor.text).toBe(`- [x] ${words}\n川`)
    await editor.control({ delay: 0 })
    await waitForSave()
    expect(await countRecords(words)).toBe(1)
  })

  // Value: protects=a fast writer in a full note; fails_when=letters typed while the finish is being saved go away, or make a note that cannot be saved; no_claim=a line of their own, for which there is no room.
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

  // Value: protects=every letter in a nearly full note; fails_when=the mark that is still to come takes places away, or letters take its place and the note cannot be saved any more; no_claim=a line of their own, for which there is no room.
  test.each<
    [
      what: string,
      room: number,
      end: string,
      act: () => Promise<void>,
      result: string,
    ]
  >([
    [
      'letters in another row',
      3,
      '- [ ] Tea %\nB',
      async (): Promise<void> => {
        await editor.press('ArrowUp', 'Meta+ArrowRight', 'Meta+Enter')
        await editor.press('ArrowDown', 'Meta+ArrowRight', '1', '2')
      },
      '- [x] Tea %\nB12',
    ],
    [
      'a pasted row below the second of two lines',
      14,
      'A %\nB',
      async (): Promise<void> => {
        await editor.press('ArrowUp', 'Meta+ArrowRight', 'Meta+Enter')
        await editor.press('ArrowDown', 'Meta+ArrowRight', 'Meta+Enter')
        await editor.paste('\nX')
      },
      '- [x] A %\n- [x] B\nX',
    ],
    [
      'a letter, 62 pasted ones and a letter',
      65,
      'Tea %',
      async (): Promise<void> => {
        await editor.press('Meta+Enter', 'X')
        await editor.paste('Y'.repeat(62))
        await editor.press('Z')
      },
      `Tea %X${'Y'.repeat(62)}Z`,
    ],
    [
      'a Japanese word that gets longer after the answer',
      8,
      'Tea %',
      async (): Promise<void> => {
        await editor.press('Meta+Enter')
        for (const [text, wait] of [
          ['か', 700],
          ['東京', 50],
        ] as const) {
          await editor.session.send('Input.imeSetComposition', {
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
          })
          await editor.page.waitForTimeout(wait)
        }
        await editor.session.send('Input.insertText', { text: '東京' })
      },
      'Tea %東京',
    ],
  ])(
    'before the answer to Command+Return, %s are saved in a nearly full note',
    async (_what, room, end, act, result) => {
      // Arrange
      const mine = nextWords('')
      const limit = await editor.note.evaluate(
        (field: HTMLTextAreaElement) => field.maxLength,
      )
      const last = `\n${end.replace('%', mine)}`
      const rows = `${'x'.repeat(99)}\n`.repeat(limit / 100)
      const above = rows.slice(0, limit - room - last.length)
      await editor.write(`${above}${last}`)
      await waitForSave()
      await editor.control({ delay: 400 })

      // Act
      await act()
      await editor.page.waitForTimeout(900)

      // Assert: two answers in a note of this length can take longer than that.
      await expect
        .poll(async () => (await editor.text()).slice(above.length), {
          timeout: 10_000,
        })
        .toBe(`\n${result.replace('%', mine)}`)
      await editor.control({ delay: 0 })
      await waitForSave()
      await editor.write('')
    },
    30_000,
  )

  // Value: protects=every space that somebody types; fails_when=a Japanese space behind a finished line goes away or becomes a line break; no_claim=any space right after a finish, where the new line stands for it.
  test('a Japanese space behind an older finished line is a letter', async () => {
    // Arrange
    await editor.write('B\n- [x] Tea')
    await editor.select(1)
    await editor.press('!')
    await editor.select(12)

    // Act
    await editor.page.keyboard.insertText('\u3000')

    // Assert
    expect(await editor.text()).toBe('B!\n- [x] Tea\u3000')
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
