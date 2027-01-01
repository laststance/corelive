import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import OAuthCallbackPage from './page'

const link = vi.hoisted(() => {
  const link: { query: Record<string, string> } = {
    query: { state: 'qa-flow' },
  }
  return link
})
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(link.query),
}))

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({
    user: { emailAddresses: [{ emailAddress: 'hana@example.com' }] },
  }),
}))

const fetchMock = vi.fn()
let elapsedMs = 0

beforeEach(() => {
  elapsedMs = 0
  vi.spyOn(performance, 'now').mockImplementation(() => elapsedMs)
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      token: 'synthetic-initial-ticket',
      expiresAt: Date.now() + 60_000,
      expiresInSeconds: 60,
    }),
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('opens the native app synchronously from a completed sign-in button click', async () => {
  // Arrange
  vi.useFakeTimers()
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)
  render(<OAuthCallbackPage />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100)
  })
  const currentTime = Date.now()
  vi.useRealTimers()
  vi.spyOn(Date, 'now').mockReturnValue(currentTime)
  assign.mockClear()

  // Act
  fireEvent.click(await screen.findByRole('button', { name: 'Open CoreLive' }))

  // Assert
  expect(assign).toHaveBeenLastCalledWith(
    // eslint-disable-next-line browser-security/no-credentials-in-query-params -- Synthetic fixture pins the state-bound native ticket protocol.
    'corelive://oauth/callback?state=qa-flow&token=synthetic-initial-ticket',
  )
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Open CoreLive' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Open CoreLive' })).toBeNull()
  // A shared browser can belong to someone else, so the page names the account.
  expect(screen.getByText('hana@example.com')).toBeVisible()
})

test('shows a recoverable error when the browser cannot issue a fresh native ticket', async () => {
  // Arrange
  vi.useFakeTimers()
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)
  render(<OAuthCallbackPage />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  elapsedMs = 62_100
  const currentTime = Date.now()
  vi.useRealTimers()
  vi.spyOn(Date, 'now').mockReturnValue(currentTime)
  assign.mockClear()
  fetchMock.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ error: 'Please restart sign-in from CoreLive.' }),
  })

  // Act
  fireEvent.click(await screen.findByRole('button', { name: 'Open CoreLive' }))

  // Assert
  expect(
    await screen.findByText(
      'You are signed in, but CoreLive did not open yet. Please try again.',
    ),
  ).toBeVisible()
  expect(
    screen.getByRole('heading', { name: 'Could not return to CoreLive' }),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Close this tab' })).toBeVisible()
  expect(assign).not.toHaveBeenCalled()

  // Act: recover the return ticket without repeating browser authentication.
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText('It is ready again. Press Open CoreLive.')
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Open CoreLive' }))

  // Assert
  expect(assign).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledTimes(3)
  // The visible success text can commit before its passive focus effect runs.
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Open CoreLive' })).toHaveFocus()
  })
})

test('prepares an expired native ticket before the next synchronous return click', async () => {
  // Arrange
  vi.useFakeTimers()
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)
  render(<OAuthCallbackPage />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(62_100)
  })
  elapsedMs = 62_100
  const currentTime = Date.now()
  vi.useRealTimers()
  vi.spyOn(Date, 'now').mockReturnValue(currentTime)
  assign.mockClear()
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      token: 'synthetic-refreshed-ticket',
      expiresAt: Date.now() + 60_000,
      expiresInSeconds: 60,
    }),
  })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Open CoreLive' }))
  await screen.findByText('It is ready again. Press Open CoreLive.')
  expect(assign).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Open CoreLive' }))

  // Assert
  expect(assign).toHaveBeenCalledWith(
    // eslint-disable-next-line browser-security/no-credentials-in-query-params -- Synthetic fixture pins a private native return ticket.
    'corelive://oauth/callback?state=qa-flow&token=synthetic-refreshed-ticket',
  )
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('accepts a fresh return ticket when the browser clock is two minutes ahead', async () => {
  // Arrange
  vi.useFakeTimers()
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_120_000)
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      token: 'synthetic-clock-ticket',
      expiresAt: 1_700_000_060_000,
      expiresInSeconds: 60,
    }),
  })
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)

  // Act
  render(<OAuthCallbackPage />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100)
  })
  vi.useRealTimers()
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_122_100)
  assign.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Open CoreLive' }))

  // Assert
  expect(assign).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(
    screen.getByRole('heading', { name: 'You are signed in' }),
  ).toBeVisible()
})

test('offers a retry instead of opening a ticket consumed by slow network time', async () => {
  // Arrange
  fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => {
      elapsedMs = 59_000
      return { token: 'synthetic-delayed-ticket', expiresInSeconds: 60 }
    },
  })
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)

  // Act
  render(<OAuthCallbackPage />)

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'That took too long. Please try again.',
  )
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
  expect(assign).not.toHaveBeenCalled()
})

test('asks for a sign-in when the browser has none, or an old one', async () => {
  // Arrange
  fetchMock.mockResolvedValueOnce({ ok: false, status: 401 })
  vi.spyOn(window.location, 'assign').mockImplementation(() => undefined)

  // Act
  render(<OAuthCallbackPage />)

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This browser is not signed in. Sign in here, and CoreLive opens by itself. Or start the sign-in again from CoreLive.',
  )
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})

test('refreshes the return ticket after sleep even when the monotonic clock pauses', async () => {
  // Arrange
  vi.useFakeTimers()
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
  const assign = vi
    .spyOn(window.location, 'assign')
    .mockImplementation(() => undefined)
  render(<OAuthCallbackPage />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100)
  })
  vi.useRealTimers()
  assign.mockClear()
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_120_000)

  // Act: model macOS sleep without changing the mocked monotonic clock.
  fireEvent.click(screen.getByRole('button', { name: 'Open CoreLive' }))

  // Assert
  await screen.findByText('It is ready again. Press Open CoreLive.')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(assign).not.toHaveBeenCalled()
})

// Value: protects=whoever comes back to the browser finds the tab, and reads there how the sign-in ended; fails_when=the tab is called "Sign in" after the end; no_claim=how a browser shows it.
test.each([
  [{ state: 'qa-flow' }, 'You are signed in | CoreLive'],
  [{ state: 'qa-flow', error: 'access_denied' }, 'Sign-in stopped | CoreLive'],
])('the browser tab says how the sign-in of %o ended', async (query, title) => {
  // Arrange
  vi.useFakeTimers()
  vi.spyOn(window.location, 'assign').mockImplementation(() => undefined)
  document.title = 'Sign in | CoreLive'
  const before = link.query
  link.query = query

  // Act
  render(<OAuthCallbackPage />)
  await act(async () => vi.advanceTimersByTimeAsync(2_100))

  // Assert
  expect(document.title).toBe(title)
  link.query = before
})

// Value: protects=words that a person can use; fails_when=the raw message of the browser, such as "Failed to fetch", stands below "Could not return to CoreLive"; no_claim=why the request got lost.
test('a lost request is said in words', async () => {
  // Arrange
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

  // Act
  render(<OAuthCallbackPage />)

  // Assert
  expect(
    await screen.findByText(
      'There was no answer. Check your connection, then try again.',
    ),
  ).toBeVisible()
  expect(screen.queryByText(/Failed to fetch/)).toBeNull()
})
