import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type * as Navigation from 'next/navigation'
import { usePathname } from 'next/navigation'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { readWaitingPress, setWaitingPress } from '@/lib/waitingPress'

import { listSearchEntries } from '../_content/searchHelp'

import { HelpSearch } from './HelpSearch'

vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof Navigation>()),
  usePathname: vi.fn(() => '/help'),
}))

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

/** Lets a closed search stay in the page as while it fades out, which the test page does not do by itself. */
function fadeOut(): void {
  const read = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) =>
      new Proxy(read(element), {
        get: (style, name) =>
          name === 'animationName'
            ? `fade-${element.getAttribute('data-state')}`
            : Reflect.get(style, name, style),
      }),
  )
}

beforeEach(() => {
  assign = vi.fn()
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  // The list scrolls to the chosen result, and the test page has no layout.
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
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
  expect(options[0]).toHaveTextContent('How do I get the same lines every day?')
  expect(options[0]).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{ArrowDown}')
  expect(options[1]).toHaveTextContent('Daily lines')
  expect(options[1]).toHaveAttribute('aria-selected', 'true')
  // A screen reader says the result that Enter opens.
  expect(field).toHaveAttribute('aria-activedescendant', options[1]!.id)
  await user.keyboard('{Enter}')

  // Assert
  expect(assign).toHaveBeenCalledExactlyOnceWith(
    '/help/reference/mac-settings#daily-lines-daily-lines',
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
  await user.keyboard('daily lines{ArrowDown}{Enter}')

  // Assert
  await waitFor(() =>
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      '/help/reference/mac-settings#daily-lines-daily-lines',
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

// Value: protects=a person who goes back and forth between pages; fails_when=the pages they read are not offered, the
// open page or a wrong address is among them, or one stands there twice; no_claim=other tabs, which keep a list of their own.
test('an open search offers the pages that a person read before this one', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  onTestFinished(() => {
    vi.mocked(usePathname).mockReturnValue('/help')
  })
  const { rerender } = render(<HelpSearch />)
  // The frame stays while a person goes from page to page.
  for (const address of [
    '/help/free',
    '/help/sound',
    '/help/undo',
    '/help/reference/menus',
    '/help/undo',
    '/help/nothing',
    '/help',
    '/help/where-is-my-writing',
  ]) {
    vi.mocked(usePathname).mockReturnValue(address)
    rerender(<HelpSearch />)
  }

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))

  // Assert
  const read = await screen.findByRole('group', { name: 'Pages you read' })
  expect(
    within(read)
      .getAllByRole('option')
      .map((option) => option.firstChild?.textContent),
  ).toEqual([
    'How do I bring a finished line back?',
    'Menus',
    'How do I turn off the sound?',
  ])
  expect(
    within(screen.getByRole('group', { name: 'Try one of these' })).queryByRole(
      'option',
      { name: /^(How do I bring a finished line back|Where is my writing)/ },
    ),
  ).toBeNull()
})

// Value: protects=a person whose browser keeps nothing; fails_when=the search breaks without a storage; no_claim=which
// browsers do that.
test('the search opens when the browser keeps nothing', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  })
  render(<HelpSearch />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))

  // Assert
  expect(
    await screen.findByRole('group', { name: 'Try one of these' }),
  ).toBeVisible()
  expect(screen.queryByRole('group', { name: 'Pages you read' })).toBeNull()
})

// Value: protects=a person who sees "Save" several times among the results; fails_when=nothing says which one stands
// where; no_claim=the order of the results.
test('results with the same name say in which part of the window each one stands', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  await user.keyboard('save')

  // Assert
  await screen.findByRole('group', { name: 'LiveEditor' })
  const names = screen
    .getAllByRole('option')
    .map((option) => option.firstChild?.textContent)
  expect(names).toContain('Save · Daily lines')
  expect(names).toContain('Save · The form of a category')
  expect(names).toContain('Save · Categories')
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
  expect(screen.getAllByRole('option')).toHaveLength(7)
  expect(screen.getByText('7 results')).toHaveAttribute('role', 'status')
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
    '/help/report-a-problem',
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
    await user.keyboard('{Meta>}k{/Meta}')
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

test('Escape closes the search and gives the focus back, and typing replaces the last word', async () => {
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
  expect(screen.getByRole('combobox')).toHaveValue('undo')
  await user.keyboard('font')
  expect(screen.getByRole('combobox')).toHaveValue('font')
  // The data is already there.
  expect(fetchData).toHaveBeenCalledOnce()
})

// Value: protects=the place of a person who uses the keyboard; fails_when=⌘K in the open search takes its own field
// for the place to return to, or a way out keeps the old word; no_claim=nothing beyond protects.
test('a second ⌘K closes the search and goes back, and Close keeps the word too', async () => {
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

  // Assert
  await waitFor(() => expect(link).toHaveFocus())
  expect(screen.queryByRole('dialog')).toBeNull()

  // Act
  await user.keyboard('{Meta>}k{/Meta}undo')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await user.keyboard('{Meta>}k{/Meta}')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('undo')
})

// Value: protects=the first letters of a search that opens again at once; fails_when=the closed one, which gives the
// keyboard back a moment later, takes it from the new one and selects the letters; no_claim=the time while the search
// fades out, which the test page does not have and apps/web/e2e/visitor.test.ts covers.
test('a search that opens again at once keeps the letters that are typed meanwhile', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)
  const pressSearchKey = (): unknown =>
    fireEvent.keyDown(document.activeElement!, { key: 'k', metaKey: true })
  pressSearchKey()

  // Act: closed, open again and the first letters, all before the closed one gives the keyboard back
  pressSearchKey()
  pressSearchKey()
  const field = screen.getByRole<HTMLInputElement>('combobox')
  fireEvent.change(field, { target: { value: 'fo' } })
  field.setSelectionRange(2, 2)
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  await user.keyboard('nt')

  // Assert
  expect(field).toHaveFocus()
  expect(field).toHaveValue('font')
})

// Value: protects=the next words of somebody without a connection; fails_when=a result that waits for the connection
// opens while they type in the search again; no_claim=the notice about the page that waits.
test('a result that waits for the connection does not open over a search that is open again', async () => {
  // Arrange: the data of the search is there, and then the connection goes
  const user = userEvent.setup()
  const answer = serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  let connect = (): void => undefined
  answer.mockReturnValue(
    new Promise((resolve) => {
      connect = (): void => resolve(new Response())
    }),
  )
  await user.keyboard('undo{Enter}')

  // Act: the connection is back while somebody types
  await user.keyboard('{Meta>}k{/Meta}font')
  await act(async () => connect())

  // Assert
  expect(assign).not.toHaveBeenCalled()
  expect(screen.getByRole('combobox')).toHaveValue('font')
})

// Value: protects=the page that somebody reads; fails_when=a key after Escape still chooses a result of the search that
// fades out; no_claim=how long it fades.
test('Enter right after Escape opens no result', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  fadeOut()
  render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')

  // Act
  await user.keyboard('undo{Escape}')
  expect(screen.getByRole('dialog')).toHaveAttribute('data-state', 'closed')
  await user.keyboard('{Enter}')

  // Assert
  expect(assign).not.toHaveBeenCalled()
})

// Value: protects=a page that somebody asked for without a connection; fails_when=a look into the search gives it up;
// no_claim=the notice about the page that waits.
test('a page that waits for the connection still waits after a look into the search', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  setWaitingPress('“EXP+”')
  onTestFinished(() => setWaitingPress(null))
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')
  await user.keyboard('{Escape}')

  // Assert
  expect(readWaitingPress()).toBe('“EXP+”')
})

// Value: protects=what somebody has typed when a failed page loads itself again; fails_when=only a closed search keeps
// its words; no_claim=the reload itself.
test('the words of an open search are there again after the page was loaded anew', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  const page = render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}font')

  // Act
  page.unmount()
  render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('font')
})

// Value: protects=a word that somebody types before the data is there; fails_when=the words of a wrong address take its
// place when the data arrives, or when the search opens again; no_claim=which words an address has.
test('a word that is typed while the data loads stays, also beside the words of a wrong address', async () => {
  // Arrange
  const user = userEvent.setup()
  const data = Promise.withResolvers<Response>()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => data.promise),
  )
  render(<HelpSearch words={['export', 'notes']} />)
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  await user.keyboard('und')

  // Act
  await act(async () => data.resolve(Response.json(listSearchEntries())))
  await user.keyboard('o')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('undo')
  expect(screen.getAllByRole('option')[0]).toHaveTextContent(/undo/i)

  // Act
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Search the help' }))

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('undo')
})

// Value: protects=the words of a wrong address for somebody who opens the search before its data is there; fails_when=the
// words come only after closing and opening again, or the next letter stands behind them in place of replacing them;
// no_claim=which words an address has.
test('the words of a wrong address come into an open search with the data, and the next letter replaces them', async () => {
  // Arrange: the search is open, with the word of an earlier one
  const user = userEvent.setup()
  sessionStorage.setItem('corelive-help-search', 'font')
  const data = Promise.withResolvers<Response>()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => data.promise),
  )
  render(<HelpSearch words={['export', 'notes']} />)
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  const field = screen.getByRole('combobox')
  expect(field).toHaveValue('font')

  // Act
  await act(async () => data.resolve(Response.json(listSearchEntries())))

  // Assert
  expect(field).toHaveValue('export notes')
  expect(
    screen.getByRole('option', {
      name: /^How do I open and save text files\?/,
    }),
  ).toBeVisible()

  // Act
  await user.keyboard('undo')

  // Assert
  expect(field).toHaveValue('undo')
})

// Value: protects=a word that somebody has typed at a wrong address; fails_when=the words of the address take its place
// once the page was loaded anew, which can happen by itself; no_claim=the reload itself.
test('a word that was typed at a wrong address stays for the next search after the page was loaded anew', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  vi.mocked(usePathname).mockReturnValue('/export-notes')
  onTestFinished(() => void vi.mocked(usePathname).mockReturnValue('/help'))
  const page = render(<HelpSearch words={['export', 'notes']} />)
  await user.click(
    await screen.findByRole('button', {
      name: 'Search the help for “export notes”',
    }),
  )
  await user.keyboard('undo')

  // Act
  page.unmount()
  render(<HelpSearch words={['export', 'notes']} />)
  await user.click(screen.getByRole('button', { name: 'Search the help' }))
  await screen.findAllByRole('option')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('undo')
})

// Value: protects=people who use the keyboard on the links below the field; fails_when=Enter there opens a result or
// does nothing; no_claim=nothing beyond protects.
test('Enter on a button of the search presses that button and opens no result', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(new TypeError('Failed to fetch'), Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  const again = await screen.findByRole('button', { name: 'Try again' })
  again.focus()
  await user.keyboard('{Enter}')

  // Assert
  expect(await screen.findAllByRole('option')).toHaveLength(5)

  // Act
  screen.getByRole('button', { name: 'Close' }).focus()
  await user.keyboard('{Enter}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(assign).not.toHaveBeenCalled()
})

test('⌘ and a click leave a result to the browser, which opens a new tab', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  const [result] = await screen.findAllByRole('option')
  await user.keyboard('{Meta>}')
  await user.click(result!)
  await user.keyboard('{/Meta}')

  // Assert
  expect(result).toHaveAttribute('href', '/help/first-line')
  expect(assign).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeVisible()
})

// Value: protects=the way on from an empty search; fails_when=the page jumps to the questions and then back to the
// button, because the button takes the focus last; no_claim=the scrolling itself, which needs a real browser.
test('on the start of the help, "all questions" leads there and does not come back to the button', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  window.history.replaceState(null, '', '/help')
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  render(<HelpSearch />)
  const button = screen.getByRole('button', { name: 'Search the help' })

  // Act
  await user.click(button)
  await screen.findAllByRole('option')
  await user.keyboard('kanban')
  await user.click(screen.getByRole('link', { name: 'all questions' }))

  // Assert
  await waitFor(() =>
    expect(assign).toHaveBeenCalledExactlyOnceWith('/help#questions'),
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button).not.toHaveFocus()
})

test('after Try again, a person can go on typing', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(new TypeError('Failed to fetch'), Response.json(listSearchEntries()))
  render(<HelpSearch />)

  // Act
  await user.keyboard('{Meta>}k{/Meta}')
  await user.click(await screen.findByRole('button', { name: 'Try again' }))
  await screen.findAllByRole('option')
  await user.keyboard('undo')

  // Assert
  expect(screen.getByRole('combobox')).toHaveValue('undo')
})

test('Escape that cancels a Japanese conversion leaves the search open', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')

  // Act
  fireEvent.keyDown(screen.getByRole('combobox'), {
    key: 'Escape',
    isComposing: true,
  })

  // Assert
  expect(screen.getByRole('dialog')).toBeVisible()
})

test.each([
  { platform: 'MacIntel', keys: '{Control>}k{/Control}', opens: false },
  { platform: 'MacIntel', keys: '{Meta>}k{/Meta}', opens: true },
  { platform: 'Win32', keys: '{Control>}k{/Control}', opens: true },
])(
  'on $platform, $keys opens the search: $opens',
  async ({ platform, keys, opens }) => {
    // Arrange
    const user = userEvent.setup()
    serve(Response.json(listSearchEntries()))
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    render(<HelpSearch />)

    // Act
    await user.keyboard(keys)

    // Assert
    // On a Mac, Control and K delete the rest of a line in every text field.
    expect(screen.queryAllByRole('dialog')).toHaveLength(opens ? 1 : 0)
  },
)

test('⌘ and a click on "all questions" keep the search open and leave the new tab to the browser', async () => {
  // Arrange
  const user = userEvent.setup()
  serve(Response.json(listSearchEntries()))
  render(<HelpSearch />)
  await user.keyboard('{Meta>}k{/Meta}')
  await screen.findAllByRole('option')
  await user.keyboard('kanban')

  // Act
  await user.keyboard('{Meta>}')
  await user.click(screen.getByRole('link', { name: 'all questions' }))
  await user.keyboard('{/Meta}')

  // Assert
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(assign).not.toHaveBeenCalled()
})
