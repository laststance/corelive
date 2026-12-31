import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { log } from '@/lib/logger'

import RouteError from './error'

// An in-app Next link consumes an ordinary click before the browser can navigate.
vi.mock('next/link', () => ({
  default: ({ onClick, ...props }: ComponentProps<'a'>) => (
    <a
      {...props}
      onClick={(event) => {
        onClick?.(event)
        event.preventDefault()
      }}
    />
  ),
}))

vi.mock('next/navigation', () => ({ usePathname: () => '/login' }))

describe('RouteError (route-level error boundary)', () => {
  beforeEach(() => {
    // Keep test output clean; the boundary logs the real error on mount.
    vi.spyOn(log, 'error').mockImplementation(() => {})
  })

  test('says what happened, and takes the focus, when a page fails', () => {
    // Arrange: a caught client error, e.g. an outdated preload throwing.
    const retry = vi.fn()

    // Act
    render(<RouteError error={new Error('boom')} retry={retry} />)

    // Assert
    expect(
      screen.getByRole('heading', { name: 'This page could not open' }),
    ).toBeVisible()
    expect(
      screen.getByText('Something went wrong while it loaded.'),
    ).toBeVisible()
    // A screen reader hears the text, and the keyboard starts at the title.
    expect(screen.getByRole('alert')).toBeVisible()
    expect(
      screen.getByRole('heading', { name: 'This page could not open' }),
    ).toHaveFocus()
  })

  test('surfaces the real error to the logger for telemetry', () => {
    // Arrange
    const caught = new Error('boom')

    // Act
    render(<RouteError error={caught} retry={vi.fn()} />)

    // Assert: the boundary logs the underlying error while the UI stays calm.
    expect(log.error).toHaveBeenCalledWith(
      'Page boundary caught a client error:',
      caught,
    )
  })

  test('retries the crashed segment when "Try again" is pressed', async () => {
    // Arrange
    const retry = vi.fn()
    const user = userEvent.setup()
    render(<RouteError error={new Error('boom')} retry={retry} />)

    // Act: the single recovery affordance.
    await user.click(screen.getByRole('button', { name: /try again/i }))

    // Assert: Next.js reads the data again and draws the page again.
    expect(retry).toHaveBeenCalledTimes(1)
  })

  test('lets the browser navigate out of a failed route to the start page', async () => {
    // Arrange
    const user = userEvent.setup()
    const retry = vi.fn()
    render(<RouteError error={new Error('Failed route')} retry={retry} />)
    const link = screen.getByRole('link', { name: 'Start page' })
    let navigates = false
    document.addEventListener(
      'click',
      (event) => {
        navigates = !event.defaultPrevented
        // Observe the default action without leaving the test document.
        event.preventDefault()
      },
      { once: true },
    )

    // Act
    await user.click(link)

    // Assert
    expect(link).toBeVisible()
    expect(link).toHaveAttribute('href', '/')
    expect(navigates).toBe(true)
    expect(retry).not.toHaveBeenCalled()
  })

  // Value: protects=a person sees that "Try again" did something; fails_when=the second failure looks like the first; no_claim=when Next.js draws the page again.
  test('says that it failed again and puts the way out first after a retry that did not help', async () => {
    // Arrange
    const user = userEvent.setup()
    const { unmount } = render(
      <RouteError error={new Error('Still down')} retry={vi.fn()} />,
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    // Act: Next.js removes the error page while it tries, and shows a new one.
    unmount()
    render(<RouteError error={new Error('Still down')} retry={vi.fn()} />)

    // Assert
    expect(
      screen.getByText(/It failed again\. The other pages may still work\.$/),
    ).toBeVisible()
  })

  test('gives a report the code that the log of the server has', () => {
    // Arrange / Act
    vi.setSystemTime(new Date('2027-01-01T09:00:00.000Z'))
    render(
      <RouteError
        error={Object.assign(new Error('Server'), { digest: '1234567' })}
        retry={vi.fn()}
      />,
    )

    // Assert
    expect(screen.getByText('1234567')).toBeVisible()
    expect(
      screen.getByRole('link', {
        name: 'Report it on GitHub (opens in a new tab)',
      }),
    ).toHaveAttribute(
      'href',
      `https://github.com/laststance/corelive/issues/new?${new URLSearchParams({
        title: 'A page could not open',
        body: 'Page: /login\nTime: 2027-01-01T09:00:00.000Z\nCode: 1234567\n\nWhat I did before:',
      }).toString()}`,
    )
    vi.useRealTimers()
  })
})
