import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { keptNote } from './keptNote'
import { TryNote } from './TryNote'

/** The note that a visitor finds. */
const EXAMPLE_TEXT =
  '- [x] Water the plants\n- [x] Reply to the landlord\n- [x] Fix the login test\nBook the dentist'
const FINISHED_TEXT =
  '- [x] Water the plants\n- [x] Reply to the landlord\n- [x] Fix the login test\n- [x] Book the dentist'

/** Reads the rows of today as the visitor sees them. */
function readToday(): string[] {
  return within(screen.getByRole('list'))
    .queryAllByRole('listitem')
    .map((row) => [...row.children].map((cell) => cell.textContent).join(' | '))
}

/**
 * Lets text arrive at the caret as a browser does it: the field has it already when the page hears of it.
 * @param isComposing - An input method is still writing the word.
 */
function arrive(
  field: HTMLTextAreaElement,
  data: string,
  inputType = 'insertText',
  isComposing = false,
): void {
  const { value, selectionStart, selectionEnd } = field
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )!.set!.call(
    field,
    value.slice(0, selectionStart) + data + value.slice(selectionEnd),
  )
  const caret = selectionStart + data.length
  field.setSelectionRange(caret, caret)
  fireEvent(
    field,
    Object.assign(new InputEvent('input', { bubbles: true, data, inputType }), {
      isComposing,
    }),
  )
}

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 31, 20, 13))
})

afterEach(() => {
  cleanup()
  keptNote.history = null
  vi.useRealTimers()
})

test('the first press of the keys finishes the open line, without a click before it', () => {
  // Arrange
  render(<TryNote />)
  expect(screen.getByText('3 finished lines')).toBeVisible()

  // Act
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(screen.getByText('4 finished lines')).toBeVisible()
  expect(readToday()).toEqual([
    'earlier | Water the plants',
    'earlier | Reply to the landlord',
    'earlier | Fix the login test',
    '8:13 PM | Book the dentist',
  ])
})

test('the square of today gets one level warmer with the first finished line', () => {
  // Arrange
  render(<TryNote />)
  const today = screen
    .getByRole('img', { name: /A made-up year/ })
    .querySelector('rect:last-of-type')
  expect(today?.getAttribute('style')).toContain('var(--hm-2)')

  // Act
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })

  // Assert
  expect(today?.getAttribute('style')).toContain('var(--hm-3)')
})

test('the button does the same, and then offers another line and the way back', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)

  // Act
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(
    screen.getByRole('button', { name: 'Write another line' }),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
  expect(screen.getByText('3 finished lines')).toBeVisible()
})

test('a visitor writes a line of their own, and the button finishes the line with the caret', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')

  // Act
  await user.clear(field)
  await user.type(field, 'Call Ada{Enter}Run 5 km')
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Assert: the first line is still open
  expect(field).toHaveValue('Call Ada\n- [x] Run 5 km')
  expect(readToday()).toEqual(['8:13 PM | Run 5 km'])
})

test('the caret stands behind the finished line at once, so the next word lands there', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  field.setSelectionRange(EXAMPLE_TEXT.length, EXAMPLE_TEXT.length)

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Assert: no frame has passed, as for a fast writer
  expect(field.value).toBe(FINISHED_TEXT)
  expect([field.selectionStart, field.selectionEnd]).toEqual([
    FINISHED_TEXT.length,
    FINISHED_TEXT.length,
  ])
})

// Value: protects=the keys go on working after a click on a text of the page, and in Safari after a click on a button; fails_when=only <body> counts as "nowhere"; no_claim=which element a browser focuses
test('the keys also work after a click on a text of the page', () => {
  // Arrange
  render(
    <main tabIndex={-1}>
      <TryNote />
    </main>,
  )
  screen.getByRole('main').focus()

  // Act
  fireEvent.keyDown(document.activeElement!, { key: 'Enter', metaKey: true })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
})

test.each([
  ['comes with the Tab key goes on where they left the note', false, 92],
  ['clicks at the start stays there', true, 0],
])('whoever %s', async (_name, isPointer, caret) => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  if (isPointer) fireEvent.pointerDown(field)
  fireEvent.focus(field)

  // Act: Safari puts the caret at the start after the focus from the keyboard, and a pointer where it is
  field.setSelectionRange(0, 0)
  fireEvent.select(field)
  await act(
    async () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => done())
      }),
  )

  // Assert
  expect(field.selectionStart).toBe(caret)
  expect(EXAMPLE_TEXT).toHaveLength(92)
})

// Value: protects=a visitor never sees half of a "- [x]", on a phone and with an input method too; fails_when=one letter of the mark is deleted alone, or a letter of the words opens the line; no_claim=which key or button deletes it
test.each([
  // what, first line after the browser's change, caret then, line that is shown, caret there
  [
    'deleting the space behind the check mark',
    '- [x]Water the plants',
    5,
    'Water the plants',
    0,
  ],
  [
    'deleting a hidden letter',
    '- x] Water the plants',
    2,
    'Water the plants',
    0,
  ],
  [
    'deleting from the middle of the mark to the start',
    '] Water the plants',
    0,
    'Water the plants',
    0,
  ],
  [
    'deleting a part of the mark with a word',
    '- [ the plants',
    3,
    ' the plants',
    0,
  ],
  [
    'deleting a letter of the words',
    '- [x] ater the plants',
    6,
    '- [x] ater the plants',
    6,
  ],
  [
    'writing a word in place of the mark',
    'Task Water the plants',
    5,
    'Task Water the plants',
    5,
  ],
])(
  '%s leaves a line that reads well',
  (_name, typed, caret, shown, caretAfter) => {
    // Arrange
    const others = EXAMPLE_TEXT.slice(EXAMPLE_TEXT.indexOf('\n'))
    render(<TryNote />)
    const field = screen.getByRole<HTMLTextAreaElement>('textbox')
    field.focus()
    field.setSelectionRange(6, 6)
    fireEvent.select(field)

    // Act
    fireEvent.change(field, {
      target: {
        value: typed + others,
        selectionStart: caret,
        selectionEnd: caret,
      },
    })

    // Assert
    expect(field).toHaveValue(shown + others)
    expect(field.selectionStart).toBe(caretAfter)

    // Act / Assert: Undo puts the text and the caret back
    fireEvent.keyDown(field, { key: 'z', metaKey: true })
    expect(field).toHaveValue(EXAMPLE_TEXT)
    expect(field.selectionStart).toBe(6)
  },
)

test('a letter in place of the mark stays, also when the mark begins with it', () => {
  // Arrange
  const others = EXAMPLE_TEXT.slice(EXAMPLE_TEXT.indexOf('\n'))
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()

  // Act: the mark is selected, and "-" is typed. Only this event says that something was typed.
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  )!.set!.call(field, `-Water the plants${others}`)
  field.setSelectionRange(1, 1)
  fireEvent(
    field,
    new InputEvent('input', { bubbles: true, inputType: 'insertText' }),
  )

  // Assert
  expect(field).toHaveValue(`-Water the plants${others}`)
  expect(field.selectionStart).toBe(1)
})

test('one of two spaces before the words can go without the check mark', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  fireEvent.change(field, { target: { value: '- [x]  Ship it' } })

  // Act
  fireEvent.change(field, {
    target: { value: '- [x] Ship it', selectionStart: 6, selectionEnd: 6 },
  })

  // Assert
  expect(field).toHaveValue('- [x] Ship it')
  expect(field.selectionStart).toBe(6)
})

test('the keys on a line that is finished already say so, and change nothing', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Assert
  expect(field).toHaveValue(FINISHED_TEXT)
  expect(
    screen.getByText(
      'This line is finished already. Write the next one below it.',
    ),
  ).toBeVisible()

  // Act / Assert: the words go away with the next change
  fireEvent.change(field, { target: { value: `${FINISHED_TEXT}\nRun` } })
  expect(screen.queryByText(/finished already/)).toBeNull()
})

test('the words about a finished line go away when the caret leaves that line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  field.setSelectionRange(8, 8)
  fireEvent.select(field)
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  expect(screen.getByText(/^This line is finished already/)).toBeVisible()

  // Act
  field.setSelectionRange(EXAMPLE_TEXT.length, EXAMPLE_TEXT.length)
  fireEvent.select(field)

  // Assert
  expect(screen.queryByText(/finished already/)).toBeNull()
})

test('a Japanese letter that finds no room for a new line does not stick to the finished one', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const almostFull = `- [x] ${'a'.repeat(493)}`
  fireEvent.change(field, { target: { value: almostFull } })
  field.setSelectionRange(499, 499)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act: the input method writes without asking first
  fireEvent.change(field, { target: { value: `${almostFull}あ` } })

  // Assert
  expect(field).toHaveValue(almostFull)
  expect(
    screen.getByText(
      'This note is full at 500 characters. Delete a line to go on.',
    ),
  ).toBeVisible()
})

test('the keys on another control belong to that control', () => {
  // Arrange
  render(
    <>
      <button type="button">Other</button>
      <TryNote />
    </>,
  )
  screen.getByRole('button', { name: 'Other' }).focus()

  // Act
  fireEvent.keyDown(screen.getByRole('button', { name: 'Other' }), {
    key: 'Enter',
    metaKey: true,
  })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
})

test('the keys never finish a line while Japanese text is being composed', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole('textbox')

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true, keyCode: 229 })

  // Assert
  expect(field).toHaveValue(EXAMPLE_TEXT)
})

test('a text that is too long is refused as a whole, and the page says so', () => {
  // Arrange
  render(<TryNote />)

  // Act
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'a'.repeat(501) },
  })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
  expect(
    screen.getByText(
      'This note takes 500 characters, so the last change was left out. Paste a shorter part.',
    ),
  ).toBeVisible()
})

test('a full note can still be shortened after a line was finished', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  fireEvent.change(field, { target: { value: 'a'.repeat(500) } })
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  expect(field).toHaveValue(`- [x] ${'a'.repeat(500)}`)

  // Act
  fireEvent.change(field, { target: { value: `- [x] ${'a'.repeat(499)}` } })

  // Assert
  expect(field).toHaveValue(`- [x] ${'a'.repeat(499)}`)
})

test('a double click finishes one line and does nothing else', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)

  // Act
  await user.dblClick(screen.getByRole('button', { name: /Finish the line/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(screen.getByRole('button', { name: /Undo/ })).toBeVisible()
})

test('the second click of a double click never takes the finish back, when Undo appears under the pointer', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Act: a browser counts both clicks, also when the second one meets another button
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }), { detail: 2 })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
})

test('the second click of a double click on Undo never finishes the line again, when Redo appears there', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Act
  fireEvent.click(screen.getByRole('button', { name: /Redo/ }), { detail: 2 })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
})

test('fast clicks on Undo go back one step each', async () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  fireEvent.change(field, { target: { value: `${FINISHED_TEXT}\nRun` } })

  // Act: a browser counts clicks that follow each other at one place
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }), { detail: 1 })
  fireEvent.click(screen.getByRole('button', { name: /Undo/ }), { detail: 2 })

  // Assert
  expect(field).toHaveValue(EXAMPLE_TEXT)
})

test('whoever hears the page learns before the first letter that a reload takes the writing away', () => {
  // Arrange / Act
  render(<TryNote />)

  // Assert
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription(
    /^Try it\..* A reload brings the example back\. CoreLive keeps what you write\.$/,
  )
})

test('the keys also work while the button of the note has the focus', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  await user.clear(field)
  await user.type(field, 'Call Ada{Enter}Run 5 km')
  await user.tab()
  expect(screen.getByRole('button', { name: /Finish the line/ })).toHaveFocus()

  // Act
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(field).toHaveValue('Call Ada\n- [x] Run 5 km')
})

test('the button never finishes another line than the one with the caret', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  await user.type(field, '{Enter}Call Ada')

  // Act: the line of the visitor is finished, and "Book the dentist" above it is still open
  await user.keyboard('{Meta>}{Enter}{/Meta}')

  // Assert
  expect(screen.queryByRole('button', { name: /Finish the line/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Write another line' }))
  expect(field).toHaveValue(`${EXAMPLE_TEXT}\n- [x] Call Ada\n`)
})

test('the note is still there when the visitor comes back from another page of the site', async () => {
  // Arrange
  const user = userEvent.setup()
  const { unmount } = render(<TryNote />)
  await user.type(screen.getByRole('textbox'), '{Enter}Call Ada')

  // Act
  unmount()
  render(<TryNote />)

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(`${EXAMPLE_TEXT}\nCall Ada`)
})

test('⌘Z takes a finished line back, and ⇧⌘Z finishes it again', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })

  // Act / Assert
  fireEvent.keyDown(field, { key: 'z', metaKey: true })
  expect(field).toHaveValue(EXAMPLE_TEXT)
  expect(screen.getByText('3 finished lines')).toBeVisible()

  // Act / Assert
  fireEvent.keyDown(field, { key: 'Z', metaKey: true, shiftKey: true })
  expect(field).toHaveValue(FINISHED_TEXT)
  expect(screen.getByText('4 finished lines')).toBeVisible()
})

test('Undo stays after more writing, and goes back step by step', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  fireEvent.change(field, { target: { value: `${FINISHED_TEXT}\nRun` } })

  // Act / Assert
  await user.click(screen.getByRole('button', { name: /Undo/ }))
  expect(field).toHaveValue(FINISHED_TEXT)
  await user.click(screen.getByRole('button', { name: /Undo/ }))
  expect(field).toHaveValue(EXAMPLE_TEXT)
  expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull()
})

test('Undo leaves the focus on the button that goes on', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Act
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Assert
  expect(screen.getByRole('button', { name: /Finish the line/ })).toHaveFocus()
})

test('an empty note is a rest day', () => {
  // Arrange
  render(<TryNote />)

  // Act
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } })

  // Assert
  expect(screen.getByText('Rest day')).toBeVisible()
  expect(readToday()).toEqual([])
})

test('without scripts the note is readable, and no button is shown that does nothing', () => {
  // Arrange / Act
  const page = new DOMParser().parseFromString(
    renderToString(<TryNote />),
    'text/html',
  ).body

  // Assert
  expect(
    [...page.querySelectorAll('s')].map((line) => line.textContent),
  ).toEqual(['Water the plants', 'Reply to the landlord', 'Fix the login test'])
  expect(page.textContent).toContain('Book the dentist')
  // It holds its place, so that the page does not jump, but nobody can see or press it.
  expect(page.querySelector('button')).toHaveClass('invisible')
  expect(page.querySelector('textarea')).toBeNull()
})

test('letters typed in the middle of a line stay in the middle', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const behindBook = EXAMPLE_TEXT.indexOf(' the dentist')

  // Act
  await user.type(field, ' now', {
    initialSelectionStart: behindBook,
    initialSelectionEnd: behindBook,
  })

  // Assert
  expect(field.value.split('\n').at(-1)).toBe('Book now the dentist')
  expect(field.selectionStart).toBe(behindBook + 4)
})

test('after the first keys without a click, the visitor goes on writing in the note', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')

  // Act
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  await user.keyboard('{Enter}Run')

  // Assert
  expect(field).toHaveFocus()
  expect(field).toHaveValue(`${FINISHED_TEXT}\nRun`)
})

test('⌘Z puts the caret back where it was, and ⇧⌘Z behind the finished line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  field.setSelectionRange(EXAMPLE_TEXT.length - 4, EXAMPLE_TEXT.length - 4)
  fireEvent.select(field)
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act / Assert
  fireEvent.keyDown(field, { key: 'z', metaKey: true })
  expect(field.selectionStart).toBe(EXAMPLE_TEXT.length - 4)

  // Act / Assert
  fireEvent.keyDown(field, { key: 'z', metaKey: true, shiftKey: true })
  expect(field.selectionStart).toBe(FINISHED_TEXT.length)
})

test('Redo beside Undo makes the change again without a keyboard', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Act
  await user.click(screen.getByRole('button', { name: /Redo/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(screen.queryByRole('button', { name: /Redo/ })).toBeNull()
})

test('a letter too many leaves the caret in its place and says that the note is full', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  fireEvent.change(field, { target: { value: 'a'.repeat(500) } })
  field.setSelectionRange(10, 10)
  fireEvent.select(field)

  // Act
  fireEvent.change(field, { target: { value: 'a'.repeat(501) } })

  // Assert
  expect(field).toHaveValue('a'.repeat(500))
  expect(field.selectionStart).toBe(10)
  expect(
    screen.getByText(
      'This note is full at 500 characters. Delete a line to go on.',
    ),
  ).toBeVisible()
})

test('after the keys, the button opens a new line at once', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })

  // Act
  await user.click(screen.getByRole('button', { name: 'Write another line' }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(`${FINISHED_TEXT}\n`)
})

test('the button of an empty note only puts the caret there, so Redo stays', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')
  await user.clear(field)
  await user.type(field, 'R')
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Write a line' }))
  await user.click(screen.getByRole('button', { name: /Redo/ }))

  // Assert
  expect(field).toHaveValue('R')
})

test('finished lines look as in the app: a check mark, and the text stays as it is', () => {
  // Act
  const { container } = render(<TryNote />)

  // Assert
  expect(container.querySelectorAll('[data-finished-check]')).toHaveLength(3)
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
})

// Value: protects=strikes and check marks stand on their lines; fails_when=an element comes between them and the field, and they lose its place; no_claim=the pixels, which `pnpm qa:widths` measures in both engines
test('the layer of the strikes and the one of the check marks find the note beside them', () => {
  // Act
  const { container } = render(<TryNote />)

  // Assert
  const field = screen.getByRole('textbox')
  for (const mark of ['[data-finished-title]', '[data-finished-check]']) {
    const layer = container.querySelector(mark)?.closest('[aria-hidden]')
    expect(layer?.parentElement).toBe(field.parentElement)
  }
})

test('whoever goes on writing after the keys starts the next line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  arrive(field, 'C')

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\nC`)
  expect(field.selectionStart).toBe(FINISHED_TEXT.length + 2)
})

test('a finished line that a visitor corrects later stays one line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const end = '- [x] Water the plants'.length
  field.focus()
  field.setSelectionRange(end, end)

  // Act
  arrive(field, '!')

  // Assert
  expect(field).toHaveValue(
    EXAMPLE_TEXT.replace('Water the plants', 'Water the plants!'),
  )
})

test('a click behind another finished line corrects that line, also right after the keys', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  const end = '- [x] Water the plants'.length
  field.setSelectionRange(end, end)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act
  arrive(field, '!')

  // Assert
  expect(field).toHaveValue(
    FINISHED_TEXT.replace('Water the plants', 'Water the plants!'),
  )
})

// Value: protects=a visitor who clicks behind the last finished line and writes gets a new line; fails_when=the letters stick to the finished words ("Water the plantsCall mum"); no_claim=where the browser puts the caret for a real click
test('a click behind the last finished line goes on with the next line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  // The visitor reads another line first, so the caret has left the end.
  field.setSelectionRange(8, 8)
  fireEvent.select(field)
  fireEvent.click(field)
  arrive(field, 'x')
  const corrected = `${FINISHED_TEXT.slice(0, 8)}x${FINISHED_TEXT.slice(8)}`
  expect(field).toHaveValue(corrected)

  // Act
  field.setSelectionRange(corrected.length, corrected.length)
  fireEvent.select(field)
  fireEvent.click(field)
  arrive(field, 'C')

  // Assert
  expect(field).toHaveValue(`${corrected}\nC`)
})

// Value: protects=the same for a line that ends with a space or has empty rows below it; fails_when=only the exact end of the text counts; no_claim=where a real click lands
test.each([
  ['a space at its end', '- [x] Call Ada ', 15, '- [x] Call Ada \nC'],
  ['empty rows below it', '- [x] Call Ada\n\n', 14, '- [x] Call Ada\nC\n\n'],
])(
  'a click behind the last finished line goes on with the next line, also with %s',
  (_name, text, caret, result) => {
    // Arrange
    render(<TryNote />)
    const field = screen.getByRole<HTMLTextAreaElement>('textbox')
    fireEvent.change(field, { target: { value: text } })

    // Act
    field.setSelectionRange(caret, caret)
    fireEvent.select(field)
    fireEvent.click(field)
    arrive(field, 'C')

    // Assert
    expect(field).toHaveValue(result)
  },
)

// Value: protects=a click behind a line above corrects it, even when that line was finished last; fails_when=the place of the last finish outlives the click; no_claim=where a real click lands
test('a click behind the line that was finished last corrects it when another line stands below', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  fireEvent.change(field, { target: { value: 'Call Ada\n- [x] Run 5 km' } })
  field.setSelectionRange(8, 8)
  fireEvent.select(field)
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  expect(field).toHaveValue('- [x] Call Ada\n- [x] Run 5 km')

  // Act
  fireEvent.click(field)
  arrive(field, '!')

  // Assert
  expect(field).toHaveValue('- [x] Call Ada!\n- [x] Run 5 km')
  expect(field.selectionStart).toBe('- [x] Call Ada!'.length)
})

test('a letter that does not fit behind the last line leaves no empty row and says why', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const almostFull = `- [x] ${'a'.repeat(493)}`
  fireEvent.change(field, { target: { value: almostFull } })
  field.setSelectionRange(499, 499)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act
  arrive(field, 'C')

  // Assert
  expect(field).toHaveValue(almostFull)
  expect(
    screen.getByText(
      'This note is full at 500 characters. Delete a line to go on.',
    ),
  ).toBeVisible()
})

test('with room for one more character, a space becomes the line break that it stands for', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const almostFull = `- [x] ${'a'.repeat(493)}`
  fireEvent.change(field, { target: { value: almostFull } })
  field.setSelectionRange(499, 499)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act
  arrive(field, ' ')

  // Assert
  expect(field).toHaveValue(`${almostFull}\n`)
  expect(field.selectionStart).toBe(500)
})

test.each([
  [
    'with room, a Japanese word gets its new line before the first letter',
    10,
    1,
  ],
  [
    'without room, the first key of a Japanese word leaves no empty row',
    493,
    0,
  ],
])('%s', (_name, length, lineBreaks) => {
  // Arrange: the browser inserts the line break itself
  const insertText = vi.fn()
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: insertText,
  })
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const text = `- [x] ${'a'.repeat(length)}`
  fireEvent.change(field, { target: { value: text } })
  field.setSelectionRange(text.length, text.length)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act
  fireEvent.keyDown(field, { key: 'Process', keyCode: 229 })

  // Assert
  expect(insertText).toHaveBeenCalledTimes(lineBreaks)
  Reflect.deleteProperty(document, 'execCommand')
})

// Value: protects=dictated and pasted text stands whole on the next line, and typing goes on behind it; fails_when=it sticks to the finished line, or the caret lands inside a word; no_claim=what a dictation app sends, which was tried in Chromium and WebKit
test.each([
  ['dictation that inserts a text', 'insertText'],
  ['dictation that replaces a text', 'insertReplacementText'],
  ['a paste', 'insertFromPaste'],
])('%s right after a finished line stands on the next line', (_name, kind) => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  arrive(field, 'Dictated words', kind)
  for (const letter of ' and more') arrive(field, letter)

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\nDictated words and more`)
  expect(screen.getByText('4 finished lines')).toBeVisible()
})

test('a word of an input method that starts without a key moves to the next line when it is done', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  const end = FINISHED_TEXT.length

  // Act: the word changes while it is written, and nobody touches the text under it
  fireEvent.compositionStart(field)
  arrive(field, 'にほ', 'insertCompositionText', true)
  expect(field).toHaveValue(`${FINISHED_TEXT}にほ`)
  field.setSelectionRange(end, end + 2)
  arrive(field, '日本', 'insertCompositionText', true)
  fireEvent.compositionEnd(field)

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\n日本`)
  expect(field.selectionStart).toBe(end + 3)

  // Act / Assert: one Undo takes the word and its line back
  fireEvent.keyDown(field, { key: 'z', metaKey: true })
  expect(field).toHaveValue(FINISHED_TEXT)
})

// Value: protects=a correction inside the last finished line stays in it; fails_when=the place of the finish is taken for the place of the letter, which looks the same with two equal letters; no_claim=none beyond protects
test('a letter in the middle of the line that was just finished corrects it, also beside the same letter', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  fireEvent.change(field, { target: { value: 'Call' } })
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  const beforeLastLetter = '- [x] Cal'.length
  field.setSelectionRange(beforeLastLetter, beforeLastLetter)
  fireEvent.select(field)

  // Act
  arrive(field, 'l')

  // Assert
  expect(field).toHaveValue('- [x] Calll')
  expect(field.selectionStart).toBe(beforeLastLetter + 1)
})

test('after a paste that does not fit, a shorter one still stands on the next line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  arrive(field, 'a'.repeat(500), 'insertFromPaste')

  // Act
  arrive(field, 'Call mum', 'insertFromPaste')

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\nCall mum`)
})

test('pasted spaces and empty rows stay as they are, below the finished line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  arrive(field, '  \n  ', 'insertFromPaste')

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\n  \n  `)
})

test.each([
  ['with room, one Undo takes it back as a whole', 10, true],
  ['without room, it is refused, and Redo does not bring it', 493, false],
])('a word that takes a while to choose: %s', (_name, length, isFitting) => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const text = `- [x] ${'a'.repeat(length)}`
  fireEvent.change(field, { target: { value: text } })
  field.setSelectionRange(text.length, text.length)
  fireEvent.select(field)
  fireEvent.click(field)

  // Act: two seconds between the letters and the choice
  arrive(field, 'に', 'insertCompositionText', true)
  vi.setSystemTime(Date.now() + 2_000)
  field.setSelectionRange(text.length, text.length + 1)
  arrive(field, '日', 'insertCompositionText', true)
  vi.setSystemTime(Date.now() + 2_000)
  fireEvent.compositionEnd(field)

  // Assert
  expect(field).toHaveValue(isFitting ? `${text}\n日` : text)

  // Act / Assert
  if (isFitting) {
    fireEvent.keyDown(field, { key: 'z', metaKey: true })
    expect(field).toHaveValue(text)
  } else expect(screen.queryByRole('button', { name: /Redo/ })).toBeNull()
})

test('a word that the input method takes back leaves nothing behind, and the next one stands below', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  const end = FINISHED_TEXT.length

  // Act: the word is written and deleted again before it is done
  arrive(field, 'に', 'insertCompositionText', true)
  field.setSelectionRange(end, end + 1)
  arrive(field, '', 'insertCompositionText', true)
  fireEvent.compositionEnd(field)

  // Assert
  expect(field).toHaveValue(FINISHED_TEXT)
  arrive(field, 'Run')
  expect(field).toHaveValue(`${FINISHED_TEXT}\nRun`)

  // Act / Assert: Undo does not bring the word back
  fireEvent.keyDown(field, { key: 'z', metaKey: true })
  expect(field).toHaveValue(FINISHED_TEXT)
})

test('one pasted space is a space, on the next line', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  arrive(field, ' ', 'insertFromPaste')

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\n `)
})

test('a paste that does not fit keeps the selection, so a shorter one replaces it', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  const start = EXAMPLE_TEXT.length - 'dentist'.length
  field.focus()
  field.setSelectionRange(start, EXAMPLE_TEXT.length)
  fireEvent.select(field)
  arrive(field, 'a'.repeat(500), 'insertFromPaste')

  // Act
  arrive(field, 'hairdresser', 'insertFromPaste')

  // Assert
  expect(field).toHaveValue(EXAMPLE_TEXT.replace('dentist', 'hairdresser'))
})

test('the main button hears a key right after Undo', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))
  await user.click(screen.getByRole('button', { name: /Undo/ }))

  // Act: Undo has given the focus to the main button
  await user.keyboard('{Enter}')

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
})

test('the second click of a double click on Undo does not finish the line again', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Act: the longer button of the open line comes under the pointer
  await user.click(screen.getByRole('button', { name: /Undo/ }))
  await user.click(screen.getByRole('button', { name: /Finish the line/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
})

test('a paste that does not fit leaves no empty line behind', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Act
  arrive(field, 'a'.repeat(500), 'insertFromPaste')

  // Assert
  expect(field).toHaveValue(FINISHED_TEXT)
  expect(
    screen.getByText(
      /so the last change was left out\. Paste a shorter part\./,
    ),
  ).toBeVisible()
})

test('the keys on the empty row below a line finish that line, as in the app', () => {
  // Arrange: many people press Return after a line by habit
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  fireEvent.change(field, { target: { value: `${EXAMPLE_TEXT}\n` } })
  expect(screen.getByRole('button', { name: /Finish the line/ })).toBeVisible()

  // Act
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })

  // Assert
  expect(field).toHaveValue(`${FINISHED_TEXT}\n`)
})

test('a click on a check mark means the words behind it', () => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  field.setSelectionRange(2, 2)

  // Act
  fireEvent.click(field)

  // Assert
  expect(field.selectionStart).toBe('- [x] '.length)
})

test.each([
  ['a letter', 'C', '\nC'],
  ['a space, which the new line stands for', ' ', '\n'],
])('after Redo, %s starts the next line too', (_name, letter, result) => {
  // Arrange
  render(<TryNote />)
  const field = screen.getByRole<HTMLTextAreaElement>('textbox')
  field.focus()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  fireEvent.keyDown(field, { key: 'z', metaKey: true })
  fireEvent.keyDown(field, { key: 'z', metaKey: true, shiftKey: true })

  // Act
  arrive(field, letter)

  // Assert
  expect(field).toHaveValue(FINISHED_TEXT + result)
})
