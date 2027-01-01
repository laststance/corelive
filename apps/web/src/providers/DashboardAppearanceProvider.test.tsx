import type {
  DashboardTheme,
  SetDashboardAppearance,
} from '@corelive/desktop-contract/dashboard-appearance'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import RouteError from '@/app/error'
import { useNextThemesPersistence } from '@/hooks/useThemeAxis'

import {
  DashboardAppearanceProvider,
  useDashboardThemeRetry,
  useDashboardThemeStatus,
} from './DashboardAppearanceProvider'
import { ThemeProvider } from './ThemeProvider'

const account = vi.hoisted(() => ({
  userId: 'account-a',
  isLoaded: true,
  get: vi.fn<
    (input: {
      expectedAccountId: string
    }) => Promise<{ theme: DashboardTheme | null }>
  >(),
  set: vi.fn<
    (input: SetDashboardAppearance) => Promise<{ theme: DashboardTheme | null }>
  >(),
}))
vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({
    userId: account.isLoaded ? account.userId : undefined,
    isLoaded: account.isLoaded,
  }),
}))
vi.mock('@/lib/orpc/create-client', () => ({
  createClient: () => ({
    dashboardAppearance: { get: account.get, set: account.set },
  }),
}))

function AppearanceControls() {
  const { value, setValue } = useNextThemesPersistence()
  const status = useDashboardThemeStatus()
  const retry = useDashboardThemeRetry()
  return (
    <>
      <output data-testid="theme">{value}</output>
      <button onClick={() => setValue('harbor-dark')}>Use Harbor dark</button>
      <button onClick={() => setValue('light')}>Use light</button>
      <p>Status: {status}</p>
      {retry ? <button onClick={retry}>Try again</button> : null}
    </>
  )
}

function openDashboard(content: ReactNode = <AppearanceControls />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const show = () => (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <DashboardAppearanceProvider>{content}</DashboardAppearanceProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
  const page = render(show())
  return { client, ...page, drawAgain: (): void => page.rerender(show()) }
}

beforeEach(() => {
  account.userId = 'account-a'
  account.isLoaded = true
  window.localStorage.clear()
  account.get.mockReset()
  account.set.mockReset()
})

test('a second tab accepts a theme change while the first tab is saving it', async () => {
  // Arrange
  let remote: DashboardTheme = 'light'
  const pending = Promise.withResolvers<{ theme: DashboardTheme }>()
  account.get.mockImplementation(async () => ({ theme: remote }))
  account.set.mockImplementation(async () => pending.promise)
  const first = within(openDashboard().container)
  const second = within(openDashboard().container)
  await waitFor(() => {
    expect(first.getByTestId('theme')).toHaveTextContent('light')
    expect(second.getByTestId('theme')).toHaveTextContent('light')
  })

  // Act
  fireEvent.click(first.getByRole('button', { name: 'Use Harbor dark' }))
  await waitFor(() =>
    expect(window.localStorage.getItem('corelive-theme')).toBe('harbor-dark'),
  )
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'corelive-theme',
      newValue: 'harbor-dark',
    }),
  )

  // Assert
  expect(second.getByTestId('theme')).toHaveTextContent('harbor-dark')
  expect(window.localStorage.getItem('corelive-theme')).toBe('harbor-dark')
  await act(async () => {
    remote = 'harbor-dark'
    pending.resolve({ theme: 'harbor-dark' })
    await pending.promise
  })
  expect(account.set).toHaveBeenCalledTimes(1)
})

test('choosing the cached light theme after another tab selects dark immediately restores light', async () => {
  // Arrange
  const saving = Promise.withResolvers<{ theme: DashboardTheme }>()
  account.get.mockResolvedValue({ theme: 'light' })
  account.set.mockReturnValue(saving.promise)
  openDashboard()
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )
  window.localStorage.setItem('corelive-theme', 'harbor-dark')
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'corelive-theme',
      newValue: 'harbor-dark',
    }),
  )
  expect(screen.getByTestId('theme')).toHaveTextContent('harbor-dark')
  expect(account.set).not.toHaveBeenCalled()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Use light' }))

  // Assert
  expect(screen.getByTestId('theme')).toHaveTextContent('light')
  expect(window.localStorage.getItem('corelive-theme')).toBe('light')
  await act(async () => {
    saving.resolve({ theme: 'light' })
    await saving.promise
  })
  expect(account.set).toHaveBeenCalledExactlyOnceWith({
    expectedAccountId: 'account-a',
    knowsPalettesThatFollow: true,
    theme: 'light',
  })
  expect(screen.getByTestId('theme')).toHaveTextContent('light')
})

test('a successful refresh restores the saved theme after another tab closes before saving', async () => {
  // Arrange
  account.get.mockResolvedValue({ theme: 'light' })
  const { client } = openDashboard()
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )
  window.localStorage.setItem('corelive-theme', 'harbor-dark')
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'corelive-theme',
      newValue: 'harbor-dark',
    }),
  )
  expect(screen.getByTestId('theme')).toHaveTextContent('harbor-dark')

  // Act
  await act(async () =>
    client.refetchQueries({ queryKey: ['dashboardAppearance', 'account-a'] }),
  )

  // Assert
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )
  expect(window.localStorage.getItem('corelive-theme')).toBe('light')
  expect(account.set).not.toHaveBeenCalled()
})

test('a returning browser imports its legacy theme once and another browser reads the change made in Settings', async () => {
  // Arrange
  const saved = new Map<string, DashboardTheme>()
  account.get.mockImplementation(async ({ expectedAccountId }) => ({
    theme: saved.get(expectedAccountId) ?? null,
  }))
  account.set.mockImplementation(
    async ({ theme, initializeOnly, expectedAccountId }) => {
      if (!expectedAccountId) throw new Error('Missing account')
      if (!initializeOnly || !saved.has(expectedAccountId))
        saved.set(expectedAccountId, theme)
      return { theme: saved.get(expectedAccountId)! }
    },
  )
  window.localStorage.setItem('corelive-theme', 'dark')
  const first = openDashboard()
  // Act
  await waitFor(() => expect(saved.get('account-a')).toBe('dark'))
  fireEvent.click(screen.getByRole('button', { name: 'Use Harbor dark' }))
  await waitFor(() => expect(saved.get('account-a')).toBe('harbor-dark'))
  first.unmount()
  window.localStorage.clear()
  openDashboard()
  // Assert
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('harbor-dark'),
  )
  expect(window.localStorage.getItem('corelive-theme')).toBe('harbor-dark')
  expect(account.set).toHaveBeenCalledTimes(2)
})

test('refetching a dashboard displays a new agent-selected theme and switching accounts never seeds it into the next account', async () => {
  // Arrange
  let remote: DashboardTheme = 'light'
  account.get.mockImplementation(async () => ({
    theme: account.userId === 'account-a' ? remote : null,
  }))
  account.set.mockImplementation(async ({ theme }) => ({ theme }))
  const first = openDashboard()
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )
  // Act
  remote = 'harbor-dark'
  await first.client.invalidateQueries({
    queryKey: ['dashboardAppearance', 'account-a'],
  })
  await waitFor(() =>
    expect(window.localStorage.getItem('corelive-theme')).toBe('harbor-dark'),
  )
  first.unmount()
  account.userId = 'account-b'
  openDashboard()
  // Assert
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('system'),
  )
  expect(account.set).toHaveBeenCalledWith(
    {
      theme: 'system',
      initializeOnly: true,
      expectedAccountId: 'account-b',
      knowsPalettesThatFollow: true,
    },
    expect.anything(),
  )
})

// Value: protects=the second try sends what has failed; fails_when=an undo that could not be saved is retried as the theme before it; no_claim=the words of Settings (AppearanceSettings.retry.test.tsx).
test('trying again after a failed undo sends the theme of the undo', async () => {
  // Arrange
  let remote: DashboardTheme = 'light'
  account.get.mockImplementation(async () => ({ theme: remote }))
  account.set.mockImplementationOnce(async () => {
    remote = 'harbor-dark'
    return { theme: remote }
  })
  openDashboard()
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Use Harbor dark' }))
  await screen.findByText('Status: success')
  account.set.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: 'Use light' }))
  await screen.findByText('Status: error')
  account.set.mockImplementationOnce(async ({ theme }) => {
    remote = theme
    return { theme }
  })

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  await screen.findByText('Status: success')
  expect(account.set).toHaveBeenLastCalledWith({
    expectedAccountId: 'account-a',
    knowsPalettesThatFollow: true,
    theme: 'light',
  })
  expect(screen.getByTestId('theme')).toHaveTextContent('light')
})

test('a theme that was saved although its answer got lost is not called unsaved', async () => {
  // Arrange
  let remote: DashboardTheme = 'light'
  account.get.mockImplementation(async () => ({ theme: remote }))
  account.set.mockImplementationOnce(async () => {
    remote = 'harbor-dark'
    throw new Error('The answer got lost')
  })
  openDashboard()
  await waitFor(() =>
    expect(screen.getByTestId('theme')).toHaveTextContent('light'),
  )

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Use Harbor dark' }))

  // Assert
  expect(await screen.findByText('Status: success')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(screen.getByTestId('theme')).toHaveTextContent('harbor-dark')
})

// Value: protects=what a page of the Dashboard says and where the keyboard stands stay when Clerk names the account; fails_when=the provider builds the page a second time; no_claim=how long Clerk needs.
test('a page that failed again still says so, and keeps the keyboard, when the account is known', async () => {
  // Arrange: the page was loaded again, and it fails again before Clerk has an answer.
  account.isLoaded = false
  account.get.mockResolvedValue({ theme: 'light' })
  window.sessionStorage.setItem(
    'corelive.tried',
    `${Date.now()} ${window.location.pathname}`,
  )
  const age = vi.spyOn(performance, 'now').mockReturnValue(900)
  const { drawAgain } = openDashboard(
    <RouteError error={new Error('Still broken')} retry={vi.fn()} />,
  )
  age.mockRestore()
  expect(screen.getByText(/It failed again\./)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()

  // Act
  account.isLoaded = true
  drawAgain()
  await waitFor(() => expect(account.get).toHaveBeenCalledTimes(1))

  // Assert
  expect(screen.getByText(/It failed again\./)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
})
