import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { ThemeProvider } from '@/providers/ThemeProvider'

import MainLayout from './layout'
import SettingsPage from './settings/page'

// Value: protects=Settings stays inside the app shell and the skip link lands on the content;
// fails_when=the heading, main landmark or link target goes missing; no_claim=the sign-in redirect, which QA covers.
vi.mock('@/components/AppSidebar', () => ({
  AppSidebar: () => <nav aria-label="Dashboard" />,
}))

test('Settings shows one page title inside the shared main area', () => {
  // Arrange / Act
  render(
    <ThemeProvider>
      <MainLayout>
        <SettingsPage />
      </MainLayout>
    </ThemeProvider>,
  )

  // Assert
  expect(
    screen.getByRole('heading', { level: 1, name: 'Settings' }),
  ).toBeVisible()
  expect(screen.getAllByRole('main')).toHaveLength(1)
  expect(screen.getByRole('main')).toContainElement(
    screen.getByRole('heading', { level: 1, name: 'Settings' }),
  )
})

test('the first link skips the sidebar and points at the main area', () => {
  // Arrange / Act
  render(
    <ThemeProvider>
      <MainLayout>
        <h1>Dashboard</h1>
      </MainLayout>
    </ThemeProvider>,
  )

  // Assert
  const skipLink = screen.getByRole('link', { name: 'Skip to content' })
  expect(screen.getAllByRole('link')[0]).toBe(skipLink)
  expect(skipLink).toHaveAttribute('href', '#main-content')
  expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
})
