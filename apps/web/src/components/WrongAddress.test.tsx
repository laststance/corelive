import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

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
  // Arrange: Safari does not focus a button that is clicked.
  address.pathname = '/pricing'
  render(<WrongAddress />)
  const field = await screen.findByRole('button', {
    name: 'Search the help for “pricing”',
  })

  // Act
  fireEvent.click(field)
  await userEvent.type(await screen.findByRole('combobox'), '{Escape}')

  // Assert
  await vi.waitFor(() => expect(field).toHaveFocus())
})
