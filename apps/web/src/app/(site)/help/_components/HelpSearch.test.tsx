import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { listSearchEntries } from '../_content/searchHelp'

import { HelpSearch } from './HelpSearch'

/** Where the search sends the browser. */
let assign = vi.fn()

/** Answers every request for the search data. */
function serve(...answers: (Response | Error)[]) {
  const fetchData = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!
    if (answer instanceof Error) throw answer
    return answer.clone()
  })
  vi.stubGlobal('fetch', fetchData)
  return fetchData
}

beforeEach(() => {
  assign = vi.fn()
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
  // The list scrolls to the chosen result, and the test page has no layout.
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// Value: protects=finding a setting without the mouse; fails_when=⌘K, typing, the arrow keys or Enter stops working;
// no_claim=that the browser then shows the row, which the QA with a real browser covers.
test('with the keyboard alone, a person opens the search, finds Daily lines and goes to it', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  const field = await screen.findByRole('combobox', { name: 'Search the help' })
  expect(field).toHaveFocus()
  await user.keyboard('daily lines')
  const options = await screen.findAllByRole('option')
  expect(options[0]).toHaveTextContent('Daily lines')
  expect(options[0]).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{ArrowDown}')
  expect(options[1]).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{ArrowUp}{Enter}')

  // Assert
  expect(assign).toHaveBeenCalledExactlyOnceWith(
    '/help/reference/mac-settings#liveeditor-daily-lines',
  )
  expect(screen.queryByRole('dialog')).toBeNull()
})

// Value: protects=a result on the page that is open; fails_when=the browser is sent to the row while the dialog still
// holds the focus, so that the row never gets it; no_claim=the focus itself, which needs a real browser.
test('a result on the same page opens after the dialog is gone', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  window.history.replaceState(null, '', '/help/reference/mac-settings')
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  assign.mockImplementation(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')
  await user.keyboard('daily lines{Enter}')

  // Assert
  await waitFor(() =>
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      '/help/reference/mac-settings#liveeditor-daily-lines',
    ),
  )
})

test('an open search offers the questions of a first day', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))

  // Assert
  const first = await screen.findByRole('group', { name: 'Try one of these' })
  expect(
    within(first)
      .getAllByRole('option')
      .map((option) => option.firstChild?.textContent),
  ).toEqual([
    'How do I write my first line?',
    'How do I bring a finished line back?',
    'How do I open CoreLive from any app?',
    'Where is my writing?',
    'Where did my window go?',
  ])
})

test('a person who cannot see the list hears how many results a word has', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  await screen.findAllByRole('option')
  await user.keyboard('daily lines')

  // Assert
  expect(screen.getAllByRole('option')).toHaveLength(4)
  expect(screen.getByText('4 results')).toHaveAttribute('role', 'status')
})

test('a word without results keeps the text and shows two ways on', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  await screen.findAllByRole('option')
  await user.keyboard('kanban')

  // Assert
  expect(await screen.findByText(/Nothing for “kanban”\./)).toBeVisible()
  expect(screen.getByRole('combobox')).toHaveValue('kanban')
  expect(screen.getByRole('link', { name: 'all questions' })).toHaveAttribute(
    'href',
    '/help#questions',
  )
  expect(screen.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
    'href',
    'https://github.com/laststance/corelive/issues',
  )
})

test.each([
  ['the connection is gone', new TypeError('Failed to fetch')],
  ['the server has a problem', new Response('', { status: 500 })],
])(
  'when %s, the search says so and works after Try again',
  async (_why, problem) => {
    // Arrange
    const user = userEvent.setup()
    const fetchData = serve(problem, Response.json(listSearchEntries()))
    render(<HelpSearch />)

    // Act
    await user.keyboard('{Control>}k{/Control}')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The search could not load.',
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    // Assert
    expect(await screen.findAllByRole('option')).toHaveLength(5)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchData).toHaveBeenCalledTimes(2)
  },
)

test('Escape closes the search, gives the focus back and forgets the word', async () => {
  // Arrange
  const user = userEvent.setup()
  const fetchData = serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)
  const button = screen.getByRole('button', { name: 'Search the help' })

  // Act
  await user.click(button)
  await screen.findAllByRole('option')
  await user.keyboard('undo{Escape}')

  // Assert
  await waitFor(() => expect(button).toHaveFocus())

  // Act
  await user.click(button)

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('')
  // The data is already there.
  expect(fetchData).toHaveBeenCalledOnce()
})

// Value: protects=the place of a person who uses the keyboard; fails_when=⌘K in the open search takes its own field
// for the place to return to, or a way out keeps the old word; no_claim=nothing beyond protects.
test('⌘K in the open search does not lose the way back, and Close forgets the word too', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(
    <>
      <a href="/help/undo">A link in the text</a>
      <HelpSearch />
    </>,
  )
  const link = screen.getByRole('link', { name: 'A link in the text' })
  link.focus()

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')
  await user.keyboard('undo{Meta>}k{/Meta}')
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // Assert
  await waitFor(() => expect(link).toHaveFocus())

  // Act
  await user.keyboard('{Meta>}k{/Meta}')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('')
})
