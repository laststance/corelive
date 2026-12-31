import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import RouteError from '@/app/error'

vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))

afterEach(() => vi.restoreAllMocks())

// Value: protects=a page that never arrived is not blamed on CoreLive; fails_when=a lost connection reads like a fault of the page; no_claim=every message that browsers use.
test.each([
  ['Failed to fetch', 'The connection was lost while it loaded.'],
  ['Loading chunk 12 failed', 'The connection was lost while it loaded.'],
  [
    'Failed to load chunk /_next/static/chunks/a.js',
    'The connection was lost while it loaded.',
  ],
  ['items is not iterable', 'Something went wrong while it loaded.'],
])('a page that failed with "%s" says: %s', (message, sentence) => {
  // Act
  render(<RouteError error={new Error(message)} retry={vi.fn()} />)

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(sentence)
})

test('the browser tab names the failure and not the page that is gone', () => {
  // Arrange
  document.title = 'Settings'

  // Act
  render(<RouteError error={new Error('broken')} retry={vi.fn()} />)

  // Assert
  expect(document.title).toBe('This page could not open | CoreLive')
})

// Value: protects=a page whose script did not arrive can come back; fails_when="Try again" draws the same missing script again, which the browser remembers as failed; no_claim=the new document itself.
test('"Try again" loads the page anew after a lost script, and not without a connection', async () => {
  // Arrange
  const reload = vi
    .spyOn(window.location, 'reload')
    .mockImplementation(() => undefined)
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const retry = vi.fn()
  render(
    <RouteError error={new Error('Loading chunk 12 failed')} retry={retry} />,
  )
  const button = screen.getByRole('button', { name: 'Try again' })

  // Act: a new document would only show the error page of the browser now.
  await userEvent.click(button)

  // Assert
  expect(reload).not.toHaveBeenCalled()

  // Act
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))

  // Assert: the page comes back by itself.
  expect(reload).toHaveBeenCalledTimes(1)
})

test('a failure of the server is not blamed on the connection', () => {
  // Act
  render(
    <RouteError
      error={Object.assign(new Error('Server'), { digest: '1234567' })}
      retry={vi.fn()}
    />,
  )

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'CoreLive had a problem. It is not your connection.',
  )
})
