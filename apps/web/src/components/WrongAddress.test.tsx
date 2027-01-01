import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { GET as getSearchData } from '@/app/(site)/help/search.json/route'

import { WrongAddress } from './WrongAddress'

const address = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))

const website = vi.fn(async () => getSearchData())
beforeEach(() => {
  website.mockClear()
  vi.stubGlobal('fetch', website)
})
afterEach(() => vi.unstubAllGlobals())

/** Waits until the page knows what the help can find. */
async function readHelp(): Promise<void> {
  await vi.waitFor(() => expect(website).toHaveBeenCalled())
  await act(async () => {
    await website.mock.results[0]?.value
  })
}

// Value: protects=somebody on a slow connection, or whose scripts get lost, knows what to do; fails_when=the server sends the title alone, hides the rest until the scripts run, or sends a control that does nothing without them; no_claim=how it looks, which the E2E shows.
test('the server sends what to do at a wrong address, and it needs no scripts', () => {
  // Arrange
  address.pathname = '/setings'

  // Act
  const prepared = new DOMParser().parseFromString(
    renderToString(<WrongAddress />),
    'text/html',
  )

  // Assert
  const main = within(within(prepared.body).getByRole('main'))
  expect(
    main.getByText(
      'Check the address for a typing mistake. If a link brought you here, the link may be old.',
    ),
  ).toBeVisible()
  expect(main.getByRole('link', { name: 'Start page' })).toHaveAttribute(
    'href',
    '/',
  )
  const search = main.getByRole('button', { name: 'Search the help' })
  expect(search).toHaveAttribute('type', 'submit')
  expect(search.closest('form')).toHaveAttribute('action', '/help#questions')
  expect(prepared.querySelector('.invisible')).toBeNull()
})

// Value: protects=nobody hits a button that has just changed; fails_when=the guess takes the place of the start page; no_claim=the pixels, which the E2E measures.
test('a guess leaves the start page where the server has put it', () => {
  // Arrange
  address.pathname = '/setings'

  // Act
  render(<WrongAddress />)

  // Assert
  const main = within(screen.getByRole('main'))
  expect(main.getByText('Did you mean this page?')).toBeVisible()
  expect(main.queryByText(/^Check the address/)).toBeNull()
  expect(main.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Sign in to open Settings',
    'Start page',
  ])
})

// Value: protects=nobody types the same words twice; fails_when=the words of a wrong address are thrown away, or the search opens without them or without an answer; no_claim=which answer comes first.
test('the words of a wrong address can be looked for in the help', async () => {
  // Arrange
  address.pathname = '/export-notes'
  render(<WrongAddress />)

  // Act
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Search the help for “export notes”',
    }),
  )

  // Assert
  expect(await screen.findByRole('combobox')).toHaveValue('export notes')
  expect(
    await screen.findByRole('option', {
      name: /^How do I open and save text files\?/,
    }),
  ).toBeVisible()
})

// Value: protects=what somebody typed is there again; fails_when=the words of the address take the place of a better word as soon as the search is opened once more; no_claim=the next visit.
test('a word typed in place of the offered ones stays for the next search', async () => {
  // Arrange
  address.pathname = '/export-notes'
  onTestFinished(() => window.sessionStorage.clear())
  render(<WrongAddress />)
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Search the help for “export notes”',
    }),
  )
  const typing = await screen.findByRole('combobox')
  await userEvent.clear(typing)
  await userEvent.type(typing, 'undo{Escape}')

  // Act
  await userEvent.click(
    await screen.findByRole('button', { name: 'Search the help' }),
  )

  // Assert
  expect(await screen.findByRole('combobox')).toHaveValue('undo')
})

// Value: protects=the first list that somebody sees is about their address; fails_when=a search that is open before its data comes shows the questions of a first day, keeps the next letter behind the words, or takes away what was typed meanwhile; no_claim=how long the data takes.
test.each([
  ['nothing', '', 'export notes'],
  ['a word', 'undo', 'undo'],
])(
  'a search that is open before its data comes, with %s typed in it',
  async (_, typed, asked) => {
    // Arrange
    address.pathname = '/export-notes'
    window.sessionStorage.setItem('corelive-help-search', 'font')
    onTestFinished(() => window.sessionStorage.clear())
    const data = Promise.withResolvers<Response>()
    website.mockReturnValueOnce(data.promise as never)
    render(<WrongAddress />)
    await userEvent.click(
      screen.getByRole('button', { name: 'Search the help' }),
    )
    const field = await screen.findByRole('combobox')
    if (typed) await userEvent.keyboard(typed)

    // Act
    data.resolve(getSearchData())

    // Assert
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(0)
    expect(field).toHaveValue(asked)

    // Act
    if (!typed) await userEvent.keyboard('key')

    // Assert: the next letters take the place of words that nobody typed.
    expect(field).toHaveValue(typed || 'key')
  },
)

// Value: protects=the words of the address are not lost by looking too early; fails_when=a search that was opened and closed before its data came takes the last word of another visit for good; no_claim=how long the data takes.
test('a search that was closed again before its data came still gets the words', async () => {
  // Arrange
  address.pathname = '/export-notes'
  window.sessionStorage.setItem('corelive-help-search', 'font')
  onTestFinished(() => window.sessionStorage.clear())
  const data = Promise.withResolvers<Response>()
  website.mockReturnValueOnce(data.promise as never)
  render(<WrongAddress />)
  await userEvent.click(screen.getByRole('button', { name: 'Search the help' }))
  await userEvent.type(await screen.findByRole('combobox'), '{Escape}')

  // Act
  data.resolve(getSearchData())

  // Assert
  expect(
    await screen.findByRole('button', {
      name: 'Search the help for “export notes”',
    }),
  ).toBeVisible()
})

// Value: protects=no button leads to an empty list; fails_when=the field offers words that the help does not have, or only some of them; no_claim=what else a person types there.
test.each(['/2024/roadmap', '/blog', '/features', '/help/zzz', '/terms'])(
  '"%s" offers no search that finds nothing',
  async (pathname) => {
    // Arrange
    address.pathname = pathname
    render(<WrongAddress />)

    // Act
    await readHelp()

    // Assert
    expect(
      screen.getByRole('button', { name: 'Search the help' }),
    ).toBeVisible()
  },
)

// Value: protects=a long address never makes the page stand still, and never fills it; fails_when=all words of it are compared with the whole help; no_claim=the milliseconds, which QA measures.
test('only the first words of a long address are looked for', async () => {
  // Arrange
  address.pathname = `/${'undo-line-'.repeat(200)}`

  // Act
  render(<WrongAddress />)

  // Assert
  expect(
    await screen.findByRole('button', {
      name: 'Search the help for “undo line undo line undo line undo line”',
    }),
  ).toBeVisible()
})

// Value: protects=one clear way on; fails_when=a page that was surely meant competes with a search for the mistyped word, or two controls open the same search; no_claim=which page is near.
test('a page that was probably meant has no search for the mistyped word beside it', () => {
  // Arrange
  address.pathname = '/setings'

  // Act
  render(<WrongAddress />)

  // Assert
  expect(
    screen.getByRole('link', { name: /^(Sign in to open )?Settings$/ }),
  ).toBeVisible()
  expect(
    screen
      .getAllByRole('button', { name: /search/i })
      .map((button) => button.textContent),
  ).toEqual(['Search the help⌘K'])
  expect(website).not.toHaveBeenCalled()
})

// Value: protects=the keyboard keeps its place; fails_when=the field does not take the focus in Safari, so that the closed search has nowhere to return to; no_claim=the search itself.
test('the search for the words returns to its field', async () => {
  // Arrange: Safari does not focus a button that is clicked, but the part of the page around it.
  address.pathname = '/pricing'
  render(<WrongAddress />)
  const field = await screen.findByRole('button', {
    name: 'Search the help for “pricing”',
  })

  // Act
  screen.getByRole('main').focus()
  fireEvent.click(field)
  await userEvent.type(await screen.findByRole('combobox'), '{Escape}')

  // Assert
  await vi.waitFor(() => expect(field).toHaveFocus())
})
