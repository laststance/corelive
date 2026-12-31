import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 31, 20, 13))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

test('the first press of the keys finishes the open line, without a click before it', () => {
  // Arrange
  render(<TryNote />)
  expect(screen.getByText('3 things done')).toBeVisible()

  // Act
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(screen.getByText('4 things done')).toBeVisible()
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
  await user.click(screen.getByRole('button', { name: /Finish this line/ }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(FINISHED_TEXT)
  expect(
    screen.getByRole('button', { name: 'Write another line' }),
  ).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(screen.getByRole('textbox')).toHaveValue(EXAMPLE_TEXT)
  expect(screen.getByText('3 things done')).toBeVisible()
})

test('a visitor writes a line of their own, and the button finishes the line with the caret', async () => {
  // Arrange
  const user = userEvent.setup()
  render(<TryNote />)
  const field = screen.getByRole('textbox')

  // Act
  await user.clear(field)
  await user.type(field, 'Call Ada{Enter}Run 5 km')
  await user.click(screen.getByRole('button', { name: /Finish this line/ }))

  // Assert: the first line is still open
  expect(field).toHaveValue('Call Ada\n- [x] Run 5 km')
  expect(readToday()).toEqual(['8:13 PM | Run 5 km'])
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
      'This note takes 500 characters. The last change did not fit and was left out.',
    ),
  ).toBeVisible()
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
  expect(page.querySelector('button')).toBeNull()
  expect(page.querySelector('textarea')).toBeNull()
})
