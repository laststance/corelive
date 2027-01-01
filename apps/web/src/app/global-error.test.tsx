import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import GlobalError from './global-error'

describe('GlobalError (root-layout error boundary)', () => {
  beforeEach(() => {
    // The website answers, so a try loads a new document.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
  })
  afterEach(() => {
    window.sessionStorage.clear()
    vi.unstubAllGlobals()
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
    // Not one page failed, but all of them.
    expect(
      screen.getByText('CoreLive had a problem with the whole site.'),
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

  // Value: protects=a press that did not help leaves a sign; fails_when=the new document looks like the first failure; no_claim=the reload itself, which QA presses.
  test('says that it failed again after a try that did not help, and only once', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => {})
    const user = userEvent.setup()
    const first = render(
      <GlobalError error={new Error('boom')} retry={vi.fn()} />,
    )
    expect(screen.queryByText(/It failed again\./)).toBeNull()

    // Act: the single recovery affordance loads a new document, which fails too.
    await user.click(screen.getByRole('button', { name: /try again/i }))
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    first.unmount()
    const second = render(
      <GlobalError error={new Error('boom')} retry={vi.fn()} />,
    )

    // Assert
    expect(
      screen.getByText(
        /^Last try at \d{1,2}:\d\d:\d\d( [AP]M)?\. It failed again\./,
      ),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()

    // Act: a later visit has nothing to do with that press.
    second.unmount()
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Assert
    expect(screen.queryByText(/It failed again\./)).toBeNull()
  })

  // Value: protects=no press on this page ends on the error page of the browser; fails_when=a server that does not answer gets a new document, although the browser sees a network; no_claim=why it does not answer.
  test('stays when the website does not answer, and says so', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Down')))
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => {})
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Act
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    // Assert
    expect(
      await screen.findByText('This website does not answer right now.'),
    ).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent(
      /This page opens by itself when the website answers\.$/,
    )
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute(
      'aria-disabled',
      'false',
    )
    // No link of this website is there, because each one would end on the error page of the browser.
    expect(screen.queryByRole('link', { name: /^CoreLive/ })).toBeNull()
  })

  // Value: protects=nobody looks for a fault in a connection that is fine, and nobody presses in vain while nothing answers; fails_when=a script that did not arrive is called a lost connection, or the website is asked only after a press; no_claim=why it did not arrive.
  test.each([
    [
      'answers',
      async () => new Response(),
      'A part of this page did not arrive. “Try again” loads the page anew.',
    ],
    [
      'is silent',
      async () => Promise.reject(new TypeError('Down')),
      'This website does not answer right now.',
    ],
  ])(
    'a lost script while the website %s is called what it is',
    async (_, ask, sentence) => {
      // Arrange
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const website = vi.fn(ask)
      vi.stubGlobal('fetch', website)

      // Act
      render(
        <GlobalError
          error={new Error('Loading chunk 12 failed')}
          retry={vi.fn()}
        />,
      )
      await waitFor(() => expect(website).toHaveBeenCalled())

      // Assert
      expect(await screen.findByText(sentence)).toBeVisible()
      expect(screen.queryByText(/The connection was lost/)).toBeNull()
    },
  )

  test('reloads a fresh bundle when "Try again" is pressed', async () => {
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
    await user.click(screen.getByRole('button', { name: /try again/i }))

    // Assert: a full reload is triggered; a retry is not the escape here.
    await waitFor(() => expect(reloadFreshBundle).toHaveBeenCalledTimes(1))
    expect(retry).not.toHaveBeenCalled()
  })
  test('paints the root error screen in the neutral shadcn Default palette, never the warm Warm Cathedral hex', () => {
    // Arrange: #213 made shadcn Default the applied default; the backstop must match it.
    vi.spyOn(console, 'error').mockImplementation(() => {})

    // Act
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Assert: the page, its bar and the primary retry use the Default neutral values.
    const firstButton = screen.getByRole('button', { name: 'Try again' })
    expect(screen.getByRole('alert').closest('body')).toHaveStyle({
      backgroundColor: '#ffffff',
      color: '#0a0a0a',
    })
    expect(screen.getByRole('banner')).toHaveStyle({
      borderBottom: '1px solid #e5e5e5',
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

  // Value: protects=the last page always leaves one more try; fails_when=a new document that never comes leaves the button on "Trying…" for good; no_claim=a try that helps, because the page is gone then.
  test('"Try again" can be pressed again after a try that brought no page', async () => {
    // Arrange
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByRole('button', { name: 'Trying…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await act(async () => vi.advanceTimersByTimeAsync(10_000))

    // Assert
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveAttribute(
      'aria-disabled',
      'false',
    )
    expect(screen.getByText(/^Last try at /)).toBeVisible()
    vi.useRealTimers()
  })

  // Value: protects=no press on this page ends on the error page of the browser; fails_when=a try without a connection loads a new document, or the page stays failed when the connection is back; no_claim=what the browser calls offline.
  test('waits without a connection, and opens by itself when it is back', async () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => {})
    const isOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<GlobalError error={new Error('boom')} retry={vi.fn()} />)
    expect(screen.queryByRole('link', { name: 'Start page' })).toBeNull()

    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    // Assert
    expect(await screen.findByText(/^Still no connection at /)).toBeVisible()
    expect(reload).not.toHaveBeenCalled()

    // Act: the browser finds a network, and the website answers.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response()))
    isOnline.mockReturnValue(true)
    fireEvent(window, new Event('online'))

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The connection is back.',
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'The page opens in a moment.',
    )
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  test('says that the connection is gone only as long as it is', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(window.location, 'reload').mockImplementation(() => {})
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
