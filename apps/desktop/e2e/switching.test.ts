import { readFileSync, writeFileSync } from 'node:fs'

import { expect } from 'vitest'

import { test } from './mac'

/** How long after the press the first letter comes. Nobody is faster than 0, and after 300 the note was always open. */
const MILLISECONDS = [0, 2, 5, 10, 20, 40, 80, 150, 300]

// Value: protects=every letter that follows the choice of a category; fails_when=the chosen note is not open before the next key, as up to 0.40.0, where the first letters went nowhere; no_claim=long notes and a slow disk, which the comparison with 0.40.0 in #453 has.
test.for(['a click', 'Return'] as const)(
  'after %s on a category, all letters are in its note, however fast they come',
  async (way, { mac }) => {
    // Arrange
    const app = await mac.openCoreLive()
    await app.type('General:')
    await app.createCategory('Work')
    await app.type('Work:')
    const notes = { General: 'General:', Work: 'Work:' }

    for (const milliseconds of MILLISECONDS)
      for (const name of ['General', 'Work'] as const) {
        // Act
        const words = ` ${milliseconds} ms after it`
        const category = await app.findCategory(name)
        await app.pressAndType(
          way === 'a click' ? category : null,
          words,
          milliseconds,
        )
        notes[name] += words

        // Assert
        await expect.poll(async () => app.category.innerText()).toBe(name)
        await expect.poll(async () => app.note.inputValue()).toBe(notes[name])
      }

    // Assert: the same after a start
    await app.pressMenuKey('⌘Q')
    await app.hasQuit()
    const again = await mac.openCoreLive()
    expect(await again.category.innerText()).toBe('Work')
    expect(await again.note.inputValue()).toBe(notes.Work)
    await again.openCategory('General')
    await expect.poll(async () => again.note.inputValue()).toBe(notes.General)
  },
)

// Value: protects=the first letters of a Japanese word after a click on a category (#481); fails_when=the press takes the focus out of the search field, so that for a moment no field for text has it, and macOS loses the letters of the next 0.1 s; no_claim=the input method itself, which only a check with real keys in a virtual machine can show.
test('a press on a category leaves the focus in the search field, and letting go gives it to the note', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.createCategory('Work')
  await app.openCategory('General')
  await expect.poll(async () => app.category.innerText()).toBe('General')

  // Act / Assert: let go somewhere else, and nothing is chosen
  const letGoElsewhere = await app.holdMouse(await app.findCategory('Work'))
  expect(await app.readFocus()).toBe('Search categories')
  await letGoElsewhere(app.note)
  expect(await app.category.innerText()).toBe('General')
  await app.press('Escape')

  // Act / Assert
  const letGo = await app.holdMouse(await app.findCategory('Work'))
  expect(await app.readFocus()).toBe('Search categories')
  await letGo()
  expect(await app.readFocus()).toBe('Write one thing')
  expect(await app.category.innerText()).toBe('Work')
})

// Value: protects=the first letters of a Japanese word after a click on "Create" (#481); fails_when=the press takes the focus out of the name, so that for a moment no field for text has it, and macOS loses the letters of the next 0.1 s; no_claim=the input method itself, which only a check with real keys in a virtual machine can show.
test('a press on "Create" leaves the focus in the name, and letting go gives it to the new note', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  const form = await app.openNewCategory('Work')
  const create = form.getByRole('button', { name: 'Create' })

  // Act / Assert
  const letGo = await app.holdMouse(create)
  expect(await app.readText()).toBe('Work')
  await letGo()
  await expect.poll(async () => app.category.innerText()).toBe('Work')
  expect(await app.readFocus()).toBe('Write one thing')
})

// Value: protects=the letters for a new category; fails_when=they go into its name, into the note before or nowhere; no_claim=a name that is taken.
test.for(['a click', 'Return'] as const)(
  'after %s on "Create", all letters are in the note of the new category',
  async (way, { mac }) => {
    // Arrange
    const app = await mac.openCoreLive()
    await app.type('General:')

    for (const milliseconds of MILLISECONDS) {
      const name = `New ${milliseconds}`
      const form = await app.openNewCategory(name)

      // Act
      await app.pressAndType(
        way === 'a click' ? form.getByRole('button', { name: 'Create' }) : null,
        `The first line of ${name}`,
        milliseconds,
      )

      // Assert
      await expect.poll(async () => app.category.innerText()).toBe(name)
      await expect
        .poll(async () => app.note.inputValue())
        .toBe(`The first line of ${name}`)
    }
    await app.openCategory('General')
    await expect.poll(async () => app.note.inputValue()).toBe('General:')
  },
)

// Value: protects=the letters after "Open note" in Details and in Your year; fails_when=they go nowhere, or Return on the button writes a line break into the note and splits its finished line; no_claim=none beyond protects.
test.for([
  ['Details', 'a click'],
  ['Details', 'Return'],
  ['Your year', 'a click'],
  ['Your year', 'Return'],
] as const)(
  'in %s, after %s on "Open note" all letters are in that note',
  async ([view, way], { mac }) => {
    // Arrange: a note with a finished line, and another one open
    const app = await mac.openCoreLive()
    await app.createCategory('Work')
    await app.type('Reply to Ada')
    await app.press('Meta+Enter')
    await expect
      .poll(async () => app.note.inputValue())
      .toBe('- [x] Reply to Ada')
    await app.type('Send it')
    await app.press('Meta+Enter')
    await expect
      .poll(async () => app.note.inputValue())
      .toBe('- [x] Reply to Ada\n- [x] Send it')
    await app.openCategory('General')
    const button = await app.openAgain('Send it', view)
    if (way === 'Return') await button.focus()

    // Act
    await app.pressAndType(way === 'a click' ? button : null, ' now', 0)

    // Assert
    await expect.poll(async () => app.category.innerText()).toBe('Work')
    await expect
      .poll(async () => app.note.inputValue())
      .toBe('- [x] Reply to Ada\nSend it now')
    await app.press('Meta+Enter')
    await expect
      .poll(async () => app.readFinishedLines())
      .toEqual([
        { words: 'Send it now', category: 'Work' },
        { words: 'Reply to Ada', category: 'Work' },
      ])
  },
)

// Value: protects=Command+S right after a choice; fails_when=the file of the note before is written, or the chosen one gets its file without the last letters; no_claim=a second Command+S, see NoteFiles.test.ts.
test('⌘S right after a choice writes the chosen note to its file', async ({
  mac,
}) => {
  // Arrange: a note that belongs to a file, and another one open
  const list = mac.document('list.txt')
  writeFileSync(list, 'Bread')
  const app = await mac.openCoreLive()
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)
  await expect.poll(async () => app.note.inputValue()).toBe('Bread')
  await app.press('Meta+ArrowDown')
  await app.openCategory('General')
  await expect.poll(async () => app.category.innerText()).toBe('General')

  // Act
  await app.pressAndType(await app.findCategory('list'), '\nMilk', 0)
  await app.pressMenuKey('⌘S')

  // Assert
  await expect.poll(() => readFileSync(list, 'utf8')).toBe('Bread\nMilk')
})

// Value: protects=the letters at a quit right after a choice; fails_when=CoreLive ends without them, or opens another note at the next start; no_claim=an update, which quits the same way.
test('a quit right after a choice and a few letters loses none of them', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.createCategory('Work')
  await app.openCategory('General')
  await expect.poll(async () => app.category.innerText()).toBe('General')

  // Act
  await app.pressAndType(await app.findCategory('Work'), 'Pay the rent', 0)
  await app.pressMenuKey('⌘Q')
  await app.hasQuit()

  // Assert
  const again = await mac.openCoreLive()
  expect(await again.category.innerText()).toBe('Work')
  expect(await again.note.inputValue()).toBe('Pay the rent')
})

// Value: protects=the letters while the open category is deleted; fails_when=Escape leads to a note that takes nothing, or the letters stay in a note that is gone; no_claim=none beyond protects.
test('letters typed right after the open category was deleted stand behind its writing', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.createCategory('Work')
  await app.type('Reply to Ada')
  const form = await app.openToDelete('Work', 'General')

  // Act
  await app.pressAndType(
    form.getByRole('button', { name: 'Delete category' }),
    '\u001B soon',
    0,
  )

  // Assert
  await expect.poll(async () => app.category.innerText()).toBe('General')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('Water the plants\n\nReply to Ada soon')
})

// Value: protects=a word that is being typed when main answers a deletion; fails_when=the menu, which is closed by then, shows its list again while it fades out, and the search field there takes the focus and the letters; no_claim=none beyond protects.
test('the answer to a deletion takes no letter away from somebody who has closed the menu and types on', async ({
  mac,
}) => {
  // Arrange
  const app = await mac.openCoreLive()
  await app.type('Water the plants')
  await app.createCategory('Work')
  await app.type('Reply to Ada')
  const form = await app.openToDelete('Work', 'General')

  // Act: a letter each 5 ms, so that the answer comes between two of them
  const words = ' soon, and then to Grace, and to everybody else who wrote'
  await app.pressAndType(
    form.getByRole('button', { name: 'Delete category' }),
    `\u001B${words}`,
    0,
    5,
  )

  // Assert
  await expect.poll(async () => app.category.innerText()).toBe('General')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe(`Water the plants\n\nReply to Ada${words}`)
})

// Value: protects=finished lines and the keys that correct a word; fails_when=the letters after a choice go into a finished line, or an arrow, Backspace, ⌘Return or ⌘Z right after them does something else than in a note that was open all the time; no_claim=two equal finished lines, see #392, and a real paste or input method, which need a virtual machine.
test('after a choice, letters, arrows, Backspace, ⌘Return and ⌘Z do what they do in every open note', async ({
  mac,
}) => {
  // Arrange: a note that ends with two finished lines, and another one open
  const app = await mac.openCoreLive()
  await app.createCategory('Work')
  await app.type('Tea')
  await app.press('Meta+Enter')
  await expect.poll(async () => app.note.inputValue()).toBe('- [x] Tea')
  await app.type('Milk')
  await app.press('Meta+Enter')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Tea\n- [x] Milk')
  await app.openCategory('General')
  await expect.poll(async () => app.category.innerText()).toBe('General')

  // Act: "Pay", with a wrong letter and one that was forgotten
  await app.pressAndType(await app.findCategory('Work'), '\nPyy\b←a→', 0)
  await app.press('Meta+Enter')

  // Assert
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Tea\n- [x] Milk\n- [x] Pay')

  // Act
  await app.press('Meta+z')
  await expect
    .poll(async () => app.note.inputValue())
    .toBe('- [x] Tea\n- [x] Milk\nPay')

  // Assert: both old lines still belong to their records
  await app.takeBackInDetails('Tea')
  await app.takeBackInDetails('Milk')
  await expect.poll(async () => app.note.inputValue()).toBe('Tea\nMilk\nPay')
  expect(await app.readFinishedLines()).toEqual([])
})

// Value: protects=the file that somebody opens next, and the letters before it; fails_when=letters typed right after a choice go into that file, or are gone after the window was away; no_claim=none beyond protects.
test('letters typed right after a choice stay in its note when the window goes away and a file is opened', async ({
  mac,
}) => {
  // Arrange
  const list = mac.document('list.txt')
  writeFileSync(list, 'Bread')
  const app = await mac.openCoreLive()
  await app.createCategory('Work')
  await app.openCategory('General')
  await expect.poll(async () => app.category.innerText()).toBe('General')

  // Act
  await app.pressAndType(await app.findCategory('Work'), 'Pay the rent', 0)
  await app.chooseMenu('Window', 'Show or Hide LiveEditor')
  await app.pressMenuKey('⌘O')
  await app.chooseFile(list)

  // Assert
  await expect.poll(async () => app.category.innerText()).toBe('list')
  await expect.poll(async () => app.note.inputValue()).toBe('Bread')
  await app.openCategory('Work')
  await expect.poll(async () => app.note.inputValue()).toBe('Pay the rent')
  expect(readFileSync(list, 'utf8')).toBe('Bread')
})
