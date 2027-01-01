import { render, screen } from '@testing-library/react'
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
