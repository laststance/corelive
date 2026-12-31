import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'

import { ThemeProvider } from '@/providers/ThemeProvider'

import MainLayout from './layout'
import SettingsPage from './settings/page'

// Value: protects=Settings stays inside the app shell and the skip link lands on the content;
// fails_when=the heading, main landmark or link target goes missing; no_claim=the sign-in redirect, which QA covers.
vi.mock('@/components/AppSidebar', () => ({
  AppSidebar: () => (
    <nav aria-label="Dashboard">
      <button type="button">Account</button>
      <a href="/home">Dashboard</a>
    </nav>
  ),
}))

// The account's theme needs Clerk and the server.
vi.mock('@/providers/DashboardAppearanceProvider', () => ({
  DashboardAppearanceProvider: ({ children }: { children: ReactNode }) => (
    <div data-account-theme>{children}</div>
  ),
  useDashboardThemeWriter: () => undefined,
  useDashboardThemeStatus: () => 'idle',
  useDashboardThemeRetry: () => null,
}))
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: null }),
  useClerk: () => ({ signOut: vi.fn(), openUserProfile: vi.fn() }),
}))

test('Settings shows one page title inside the shared main area', () => {
  // Arrange / Act
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ThemeProvider>
        <MainLayout>
          <SettingsPage />
        </MainLayout>
      </ThemeProvider>
    </QueryClientProvider>,
  )

  // Assert
  expect(
    screen.getByRole('heading', { level: 1, name: 'Settings' }),
  ).toBeVisible()
  expect(screen.getAllByRole('main')).toHaveLength(1)
  // The theme that the account saved reaches the whole screen.
  expect(document.querySelector('[data-account-theme]')).toContainElement(
    screen.getByRole('main'),
  )
  expect(screen.getByRole('main')).toContainElement(
    screen.getByRole('heading', { level: 1, name: 'Settings' }),
  )
})

test('the first Tab stop skips the sidebar and points at the main area', async () => {
  // Arrange
  render(
    <ThemeProvider>
      <MainLayout>
        <h1>Dashboard</h1>
      </MainLayout>
    </ThemeProvider>,
  )

  // Act
  await userEvent.tab()

  // Assert
  const skipLink = screen.getByRole('link', { name: 'Skip to content' })
  expect(skipLink).toHaveFocus()
  expect(skipLink).toHaveAttribute('href', '#main-content')
  expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
})
