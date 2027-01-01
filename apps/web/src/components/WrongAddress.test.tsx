import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { OPEN_SEARCH_EVENT } from '@/app/(site)/help/_components/openHelpSearch'

import { WrongAddress } from './WrongAddress'

const address = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))

beforeEach(() => {
  // What the search of the help can find.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async () =>
      Response.json([
        {
          title: 'What if I forgot my password?',
          detail: 'Press “Forgot password?”.',
          href: '/help/forgot-password',
          group: 'Questions',
        },
        {
          title: 'Does CoreLive cost anything?',
          detail: 'No.',
          words: 'pricing price',
          href: '/help/cost',
          group: 'Questions',
        },
      ]),
    ),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

// Value: protects=nobody types the same words twice; fails_when=the words of a wrong address are thrown away, or the search opens without them; no_claim=what the search finds.
test('the words of a wrong address can be looked for in the help', async () => {
  // Arrange
  address.pathname = '/forgot-password'
  const searched = vi.fn()
  const listen = (event: Event): void =>
    void searched(event instanceof CustomEvent ? event.detail : null)
  window.addEventListener(OPEN_SEARCH_EVENT, listen)
  render(<WrongAddress />)

  // Act
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Search for “forgot password”',
    }),
  )

  // Assert
  expect(searched).toHaveBeenCalledExactlyOnceWith('forgot password')
  window.removeEventListener(OPEN_SEARCH_EVENT, listen)
})

// Value: protects=one clear way on; fails_when=a page that was surely meant competes with a search for the mistyped word; no_claim=which page is near.
test('a page that was probably meant comes before the search', () => {
  // Arrange
  address.pathname = '/setings'

  // Act
  render(<WrongAddress />)

  // Assert
  expect(
    screen.getByRole('link', { name: /^(Sign in to open )?Settings$/ }),
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: /setings/ })).toBeNull()
})

// Value: protects=the keyboard keeps its place; fails_when=the button does not take the focus in Safari, so that the closed search has nowhere to return to; no_claim=the search itself.
test('the search for the words returns to its button', async () => {
  // Arrange: Safari does not focus a button that is clicked.
  address.pathname = '/pricing'
  render(<WrongAddress />)
  const button = await screen.findByRole('button', {
    name: 'Search for “pricing”',
  })

  // Act
  fireEvent.click(button)
  await userEvent.type(await screen.findByRole('combobox'), '{Escape}')

  // Assert
  await vi.waitFor(() => expect(button).toHaveFocus())
})

// Value: protects=no button leads to an empty list; fails_when=the words of a wrong address are offered to a search that finds nothing for them; no_claim=how well the search finds.
test('a search that would find nothing is not offered, and the start page is', async () => {
  // Arrange
  address.pathname = '/2024/roadmap'

  // Act
  render(<WrongAddress />)
  // The page has to have read the answer before "no button" says anything.
  await act(async () => new Promise((done) => setTimeout(done, 100)))
  expect(fetch).toHaveBeenCalledWith('/help/search.json')

  // Assert
  expect(screen.queryByRole('button', { name: /^Search for “/ })).toBeNull()
  expect(screen.getByRole('link', { name: 'Start page' })).toBeVisible()
})

// Value: protects=whoever wanted to sign out gets one answer; fails_when=the page says that they are signed out and then offers to search for the mistyped word; no_claim=whether the browser is really signed out.
test('whoever is signed out already is not sent to a search for “logout”', () => {
  // Arrange
  address.pathname = '/logoutt'

  // Act
  render(<WrongAddress />)

  // Assert
  expect(screen.getByText('You are signed out in this browser.')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Search for “/ })).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})
