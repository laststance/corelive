import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import GlobalError from './global-error'

describe('GlobalError (root-layout error boundary)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('renders a standalone reassuring recovery screen with no design-system deps', () => {
    // Arrange: global-error replaces the root layout, so it must render its own
    // shell with only inline styles — no globals.css, no shadcn, no logger.
    // Spy console.error for hygiene (React warns about nested <html>).
    vi.spyOn(console, 'error').mockImplementation(() => {})

    // Act
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Assert: gentle, on-brand copy renders standalone (never the built-in crash).
    expect(
      screen.getByRole('heading', {
        name: 'This site could not open',
      }),
    ).toBeVisible()
    expect(
      screen.getByText(/Something went wrong while it loaded\./),
    ).toBeVisible()
  })

  test('surfaces the caught error to console for telemetry', () => {
    // Arrange: console is the only sink global-error trusts at this layer.
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {})
    const caught = new Error('boom')

    // Act
    render(<GlobalError error={caught} retry={vi.fn()} />)

    // Assert: the boundary logs the underlying error while the UI stays calm.
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[global-error] Root layout boundary caught:',
      caught,
    )
  })

  test('retries the app shell when "Try again" is pressed', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retry = vi.fn()
    const user = userEvent.setup()
    render(<GlobalError error={new Error('boom')} retry={retry} />)

    // Act: the single recovery affordance.
    await user.click(screen.getByRole('button', { name: /try again/i }))

    // Assert: Next.js reads the data again and draws the page again.
    expect(retry).toHaveBeenCalledTimes(1)
  })

  test('reloads a fresh bundle when "Reload the page" is pressed', async () => {
    // Arrange: the root layout is universal, so a retry draws the SAME
    // failing layout and a "go home" nav can't escape it either — only a full
    // reload fetches a fresh bundle (the stale-preload fix). Spy reload to
    // assert the wiring without actually navigating the test runner.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const retry = vi.fn()
    const reloadFreshBundle = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => {})
    const user = userEvent.setup()
    render(<GlobalError error={new Error('boom')} retry={retry} />)

    // Act
    await user.click(screen.getByRole('button', { name: /reload the page/i }))

    // Assert: a full reload is triggered; a retry is not the escape here.
    expect(reloadFreshBundle).toHaveBeenCalledTimes(1)
    expect(retry).not.toHaveBeenCalled()
  })
  test('paints the root error screen in the neutral shadcn Default palette, never the warm Warm Cathedral hex', () => {
    // Arrange: #213 made shadcn Default the applied default; the backstop must match it.
    vi.spyOn(console, 'error').mockImplementation(() => {})

    // Act
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Assert: the card and the primary retry use the Default neutral values.
    const card = screen.getByRole('alert')
    const firstButton = screen.getByRole('button', { name: 'Reload the page' })
    expect(card).toHaveStyle({
      backgroundColor: '#ffffff',
      border: '1px solid #e5e5e5',
    })
    expect(firstButton).toHaveStyle({
      backgroundColor: '#171717',
      color: '#fafafa',
    })
  })

  // Value: protects=a person with a dark theme gets no white flash; fails_when=the saved theme is not read, or blocked storage breaks the last page; no_claim=the drawn colors, which QA covers.
  test.each([
    ['harbor-dark', 'dark'],
    ['light', 'light'],
    ['system', null],
  ])('follows the saved theme %s', (theme, mode) => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    window.localStorage.setItem('corelive-theme', theme)

    // Act
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Assert
    const page = screen.getByRole('alert').closest('html[lang="en"]')
    expect(page?.getAttribute('data-mode') ?? null).toBe(mode)
    window.localStorage.removeItem('corelive-theme')
  })

  // Value: protects=the last page always leaves one more try; fails_when=a retry that throws at once leaves the button on "Trying…" for good; no_claim=a retry that helps, because the page is gone then.
  test('"Try again" can be pressed again after a retry that failed at once', async () => {
    // Arrange
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const swallow = (event: ErrorEvent): void => event.preventDefault()
    window.addEventListener('error', swallow)
    const retry = vi.fn(() => {
      throw new Error('The same again')
    })
    render(<GlobalError error={new Error('boom')} retry={retry} />)

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    act(() => vi.advanceTimersByTime(5_000))

    // Assert
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute(
      'aria-disabled',
      'false',
    )
    expect(screen.getByText(/Trying again did not help yet/)).toBeVisible()
    window.removeEventListener('error', swallow)
    vi.useRealTimers()
  })

  test('says that the connection is gone only as long as it is', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const isOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)
    expect(screen.getByRole('alert')).toHaveTextContent('You are offline.')

    // Act
    isOnline.mockReturnValue(true)
    fireEvent(window, new Event('online'))

    // Assert
    expect(screen.getByRole('alert')).not.toHaveTextContent('You are offline.')
  })
})
