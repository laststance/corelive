import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { OPEN_SEARCH_EVENT } from '@/app/(site)/help/_components/openHelpSearch'

import { WrongAddress } from './WrongAddress'

const address = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname }))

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
    screen.getByRole('button', {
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
  const button = screen.getByRole('button', { name: 'Search for “pricing”' })

  // Act
  fireEvent.click(button)
  await userEvent.type(await screen.findByRole('combobox'), '{Escape}')

  // Assert
  await vi.waitFor(() => expect(button).toHaveFocus())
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
})

// Value: protects=the strongest button always leads somewhere; fails_when=the search, which can find nothing, stands before the start page; no_claim=what the search finds.
test('the start page comes before a search that can find nothing', () => {
  // Arrange
  address.pathname = '/2024/roadmap'

  // Act
  render(<WrongAddress />)

  // Assert
  const start = screen.getByRole('link', { name: 'Start page' })
  const search = screen.getByRole('button', {
    name: 'Search for “2024 roadmap”',
  })
  expect(start.compareDocumentPosition(search)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  )
})
