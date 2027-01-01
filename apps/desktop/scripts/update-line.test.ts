// @vitest-environment node
/**
 * @fileoverview The line of an update around a note in a real Chromium, with real keys and the built LiveEditor.
 *
 * Value: protects=the letters, the place and the history of somebody who writes while an update is found, downloaded
 * and ready (#336); fails_when=the line moves the note under the writer, splits a step of Command+Z, or puts a button
 * where a key or a second click lands; no_claim=the updater of main and the keys of macOS, which the hidden app and
 * the virtual machine show.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
} from 'vitest'

import { isEditorBuilt, openNotePage, type NotePage } from './openNotePage'

type Step = Parameters<NotePage['sendUpdate']>[0]

/** 200 letters with the two keys that press a button, Space and Return. */
const LETTERS = `Water the plants in the kitchen
Call Ada about Friday and the trip
Buy oat milk, rye bread and butter
Send the bill for December to Lena
Read two pages before the lamp goes out
Ask about the key of the cellar
`.slice(0, 200)

describe.skipIf(!isEditorBuilt)('the line of an update in Chromium', () => {
  let editor: NotePage
  beforeAll(async () => {
    editor = await openNotePage()
  }, 60_000)
  afterAll(async () => editor?.close())
  afterEach(async () => {
    await editor.sendUpdate(null)
    await waitUntilGone()
  })

  /** Waits until the line has given its place back to the note, after a short rest. */
  const waitUntilGone = async (): Promise<void> => {
    await editor.page
      .getByRole('group', { name: 'Update', includeHidden: true })
      .waitFor({ state: 'detached', timeout: 8000 })
  }

  /** Finds the update, and waits until nobody has used LiveEditor for five seconds. */
  const showLine = async (): Promise<void> => {
    await editor.sendUpdate('available')
    await editor.page
      .getByText('CoreLive 0.38.0 Alpha is available')
      .waitFor({ timeout: 8000 })
  }
  /** Where the note stands in its field, and how high the field is. */
  const view = async (): Promise<{ top: number; height: number }> =>
    editor.note.evaluate((field) => ({
      top: field.scrollTop,
      height: field.clientHeight,
    }))
  /** The edges of something on the screen. */
  const box = async (name: string) => {
    const found = await editor.page.getByRole('button', { name }).boundingBox()
    if (!found) throw new Error(`"${name}" cannot be seen`)
    return found
  }

  test('in a long note the last line stays in sight, and the next letter moves nothing', async () => {
    // Arrange
    await editor.write(
      Array.from({ length: 60 }, (_, index) => `Line ${index + 1}`).join('\n'),
    )
    const before = await view()

    // Act
    await showLine()
    const shown = await view()
    await editor.page.keyboard.type(' and more')
    const after = await view()

    // Assert: the field gave 40px to the line at its lower edge.
    expect(before.height - shown.height).toBe(40)
    expect(shown.top - before.top).toBe(40)
    expect(after).toEqual(shown)
    expect(await editor.text()).toMatch(/Line 60 and more$/)

    // Act
    await editor.sendUpdate(null)
    await waitUntilGone()

    // Assert
    expect((await view()).height).toBe(before.height)
  }, 20_000)

  // Value: protects=the part of a long note that somebody looks at; fails_when=the note moves although its caret stays in sight, or jumps to a caret that its writer has scrolled away from.
  test.each([
    { name: 'the caret is in the first line', caret: 0, top: 0 },
    { name: 'the caret is far below', caret: 400, top: 0 },
    { name: 'the caret is far above', caret: 0, top: 300 },
  ])(
    'the note does not move when $name',
    async ({ caret, top }) => {
      // Arrange
      await editor.write(
        Array.from({ length: 60 }, (_, index) => `Line ${index + 1}`).join(
          '\n',
        ),
      )
      await editor.select(caret)
      await editor.note.evaluate((field, place) => {
        field.scrollTop = place
      }, top)

      // Act
      await showLine()

      // Assert
      expect((await view()).top).toBe(top)
    },
    20_000,
  )

  // Value: protects=a word of the note under the ×; fails_when=the second half of a double-click selects it, so the next letter replaces it.
  test('a double-click on × leaves the caret and the words alone', async () => {
    // Arrange
    await editor.write(
      Array.from({ length: 60 }, () => 'word '.repeat(12)).join('\n'),
    )
    await showLine()
    const [start, end] = await editor.caret()

    // Act
    await editor.page
      .getByRole('button', { name: 'Dismiss update message' })
      .dblclick({ delay: 60 })

    // Assert: the next letter is written where the caret stood.
    expect(await editor.caret()).toEqual([start, end])
    const before = await editor.text()
    await editor.page.keyboard.type('!')
    expect(await editor.text()).toBe(`${before}!`)
    await waitUntilGone()
  }, 20_000)

  test('a short note and the line of "Finish the line" keep their places', async () => {
    // Arrange
    await editor.write('Call the dentist')
    const finish = await box('Finish the line')

    // Act
    await showLine()

    // Assert
    expect(await box('Finish the line')).toEqual(finish)
    expect((await view()).top).toBe(0)
    const stops: (string | null | undefined)[] = []
    for (let stop = 0; stop < 4; stop++) {
      await editor.press('Tab')
      stops.push(
        await editor.page.evaluate(
          () =>
            document.activeElement?.ariaLabel ??
            // The first words of a button; an icon before them has none.
            [...(document.activeElement?.childNodes ?? [])].find(
              ({ textContent }) => textContent,
            )?.textContent,
        ),
      )
    }
    expect(stops).toEqual([
      'Finish the line',
      'Update',
      'Download',
      'Dismiss update message',
    ])
  }, 20_000)

  // Value: protects=a letter after Tab, which leaves the note; fails_when=Chromium gives the letter to the element that had the focus when the key went down.
  test('a letter that is typed in the line of the update lands in the note', async () => {
    // Arrange
    await editor.write('Call the dentist')
    await showLine()
    const calls = (await editor.updateCalls()).length

    // Act
    await editor.press('Tab', 'Tab')
    await editor.page.keyboard.type(' today or tomorrow\n')

    // Assert: the Space right after Tab presses nothing and belongs to nobody.
    expect(await editor.text()).toBe('Call the dentisttoday or tomorrow\n')
    expect((await editor.updateCalls()).length).toBe(calls)
  }, 20_000)

  // Value: protects=200 letters with Space and Return, and one step back; fails_when=a step of the update takes a key, moves the note between two letters, or ends a step of Command+Z too early.
  test('200 letters stay in the note while the update goes through all its steps', async () => {
    // Arrange
    await editor.write('')
    await showLine()
    await editor.note.click()
    const place = await view()
    const type = async (steps: Record<number, Step>): Promise<void> => {
      for (const [index, letter] of [...LETTERS].entries()) {
        const step = steps[index]
        if (step) await editor.sendUpdate(step)
        await editor.press(letter === '\n' ? 'Enter' : letter)
      }
    }
    /** Goes back to the empty note, and counts the presses on Command+Z. */
    const goBack = async (): Promise<number> => {
      for (let count = 1; count < 100; count++) {
        await editor.press('Meta+z')
        if ((await editor.text()) === '') return count
      }
      throw new Error('Command+Z does not empty the note')
    }
    await type({})
    const undisturbed = await goBack()
    const calls = (await editor.updateCalls()).length

    // Act
    await type({
      50: 'downloading',
      100: 'failed',
      130: 'downloading',
      170: 'ready',
    })

    // Assert
    expect(await editor.text()).toBe(LETTERS)
    expect(LETTERS).toHaveLength(200)
    expect((await view()).height).toBe(place.height)
    expect((await editor.updateCalls()).slice(calls)).toEqual([])
    expect(
      await editor.page.evaluate(() => document.activeElement?.tagName),
    ).toBe('TEXTAREA')

    expect(await goBack()).toBe(undisturbed)
    for (let count = 0; count < undisturbed; count++)
      await editor.press('Shift+Meta+z')
    expect(await editor.text()).toBe(LETTERS)
  }, 90_000)

  test('a Japanese word is finished before the line comes, and keeps every letter', async () => {
    // Arrange
    await editor.write('')
    const compose = async (text: string): Promise<void> => {
      await editor.session.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    }

    // Act: the writer looks at the candidates for longer than the rest of five seconds.
    await compose('せいきゅうしょ')
    await editor.sendUpdate('available')
    await editor.page.waitForTimeout(6000)

    // Assert
    expect(
      await editor.page.getByText('CoreLive 0.38.0 Alpha is available').count(),
    ).toBe(0)

    // Act
    await compose('請求書')
    await editor.sendUpdate('downloading')
    await compose('請求書を')
    await editor.sendUpdate('ready')
    await editor.session.send('Input.insertText', { text: '請求書を送る' })

    // Assert
    expect(await editor.text()).toBe('請求書を送る')
  }, 20_000)

  test('a held Return on Download asks once, and never restarts', async () => {
    // Arrange
    await editor.write('Call the dentist')
    await showLine()
    const calls = (await editor.updateCalls()).length
    await editor.select(0, 4)
    await editor.page.getByRole('button', { name: 'Download' }).focus()

    // Act
    for (const step of [
      'failed',
      'downloading',
      'ready',
      null,
      null,
    ] as const) {
      await editor.page.keyboard.down('Enter')
      await editor.sendUpdate(step)
      // The next repeat of a held key comes a moment later, when the step can be seen.
      await editor.page.waitForTimeout(80)
    }
    await editor.page.keyboard.up('Enter')

    // Assert: the focus is back in the note, and what was selected there is still there.
    expect((await editor.updateCalls()).slice(calls)).toEqual(['download'])
    expect(await editor.text()).toBe('Call the dentist')
    await expect
      .poll(async () =>
        editor.page.evaluate(() => document.activeElement?.tagName),
      )
      .toBe('TEXTAREA')
  }, 20_000)

  test('a double-click on Download does not restart, also when the update is ready at once', async () => {
    // Arrange
    await editor.write('Call the dentist')
    await showLine()
    const calls = (await editor.updateCalls()).length
    await editor.page.evaluate(() => {
      const { update } = window.liveEditorAPI!
      const { download } = update
      update.download = async (version) => {
        const isStarted = await download(version)
        const fixture = window as unknown as {
          __offlineFixture: { update: { send: (step: string) => void } }
        }
        fixture.__offlineFixture.update.send('ready')
        update.download = download
        return isStarted
      }
    })

    // Act
    await editor.page
      .getByRole('button', { name: 'Download' })
      .dblclick({ delay: 30 })
    await editor.page.keyboard.type('!')

    // Assert
    expect((await editor.updateCalls()).slice(calls)).toEqual(['download'])
    expect(await editor.text()).toBe('Call the dentist!')
  }, 20_000)

  // Value: protects=a restart or a sentence that nobody decided about; fails_when=the next step comes between the two ends of a press, and the release counts for the button that stands there by now.
  test.each([
    { name: 'Download', more: 'with a Return on it meanwhile', key: 'Enter' },
    { name: 'Download', more: 'and nothing else', key: null },
  ])(
    'a press that began on "$name" ends nowhere after the next step, $more',
    async ({ name, key }) => {
      // Arrange
      await editor.write('Call the dentist')
      await showLine()
      const calls = (await editor.updateCalls()).length
      const pressed = editor.page.getByRole('button', { name })
      await pressed.focus()
      await pressed.hover()

      // Act
      await editor.page.mouse.down()
      if (key) await editor.press(key)
      await editor.sendUpdate('ready')
      await editor.page
        .getByRole('button', { name: 'Restart' })
        .waitFor({ timeout: 2000 })
      await editor.page.mouse.up()

      // Assert
      expect((await editor.updateCalls()).slice(calls)).toEqual(
        key ? ['download'] : [],
      )
    },
    20_000,
  )

  // Value: protects=a narrow window; fails_when=a sentence needs a third row or a button leaves the window; no_claim=the colors, which the design review looks at.
  test.each([
    'available',
    'downloading',
    'ready',
    'restarting',
    'failed',
  ] as const)(
    'at 320px the line is 40px high and whole, when the update is %s',
    async (step) => {
      // Arrange
      onTestFinished(async () =>
        editor.page.setViewportSize({ width: 480, height: 640 }),
      )
      await editor.page.setViewportSize({ width: 320, height: 480 })
      await editor.write('Call the dentist')
      await showLine()

      // Act
      await editor.sendUpdate(step)

      // Assert
      const line = editor.page
        .getByRole('button', { name: 'Dismiss update message' })
        .locator('..')
      const found = await line.boundingBox()
      expect(found).toMatchObject({ width: 320, height: 40 })
      const sentence = line.getByRole('status')
      expect(
        await sentence.evaluate((text) => [
          text.scrollWidth <= text.clientWidth,
          text.scrollHeight <= 32,
        ]),
      ).toEqual([true, true])
    },
    20_000,
  )
})
