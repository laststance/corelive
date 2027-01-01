import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

import { AppSidebar } from './AppSidebar'

// The sidebar's siblings each pull in Clerk, oRPC or Electron bridges. This
// spec is only about the nav links, so they are stubbed to nothing.
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: null, isLoaded: true }),
}))
const navigation = vi.hoisted(() => ({
  usePathname: vi.fn(() => '/home'),
  useSearchParams: vi.fn(() => new URLSearchParams()),
}))
vi.mock('next/navigation', () => navigation)
// Sidebar tests inspect the rendered destinations without mounting a Next router.
vi.mock('next/link', () => ({ default: 'a' }))
// AppSidebar.sync.test.tsx covers what it does.
vi.mock('@/hooks/useCategorySync', () => ({ useCategorySync: (): void => {} }))
vi.mock('@/app/(account)/(main)/home/_components/Category', () => ({
  Category: () => null,
}))
vi.mock('@/app/(account)/(main)/home/_components/CategoryManageDialog', () => ({
  CategoryManageDialog: () => null,
}))
vi.mock('@/app/(account)/(main)/home/_components/CategoryNoticeLine', () => ({
  CategoryNoticeLine: () => <p>Work is deleted.</p>,
}))
vi.mock('@/app/(account)/(main)/home/_components/LogoutButton', () => ({
  LogoutButton: () => null,
}))
vi.mock('@/components/ThemeSelectorMenuItem', () => ({
  ThemeSelectorMenuItem: () => null,
}))
vi.mock('@/components/auth/ElectronLoginForm', () => ({
  useIsElectron: () => false,
}))

describe('AppSidebar', () => {
  afterEach(() => vi.restoreAllMocks())
  beforeEach(() => {
    navigation.usePathname.mockReset()
    navigation.useSearchParams.mockReset()
  })

  test('marks Journal instead of Dashboard once the journal passes the middle of the window', () => {
    // Arrange
    navigation.usePathname.mockReturnValue('/home')
    navigation.useSearchParams.mockReturnValue(new URLSearchParams())
    let journalTop = 2_000
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, journalTop, 800, 900),
    )
    render(
      <SidebarProvider>
        <AppSidebar />
        <section id="journal" tabIndex={-1} aria-label="Journal" />
      </SidebarProvider>,
    )
    const dashboard = screen.getByRole('link', { name: 'Dashboard' })
    const journal = screen.getByRole('link', { name: 'Journal' })
    expect(dashboard).toHaveAttribute('aria-current', 'page')
    expect(journal).not.toHaveAttribute('aria-current')

    // Act
    journalTop = 24
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1_976)
    fireEvent.scroll(window)

    // Assert
    expect(journal).toHaveAttribute('aria-current', 'location')
    expect(dashboard).not.toHaveAttribute('aria-current')
  })

  test('keeps Dashboard marked at the top of a window tall enough to show the journal', () => {
    // Arrange
    navigation.usePathname.mockReturnValue('/home')
    navigation.useSearchParams.mockReturnValue(new URLSearchParams())
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 100, 800, 900),
    )

    // Act
    render(
      <SidebarProvider>
        <AppSidebar />
        <section id="journal" tabIndex={-1} aria-label="Journal" />
      </SidebarProvider>,
    )

    // Assert
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: 'Journal' })).not.toHaveAttribute(
      'aria-current',
    )
  })

  test('pressing Journal again brings the journal back into view although the URL is the same', () => {
    // Arrange
    navigation.usePathname.mockReturnValue('/home')
    navigation.useSearchParams.mockReturnValue(new URLSearchParams())
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockReturnValue()
    render(
      <SidebarProvider>
        <AppSidebar />
        <section id="journal" tabIndex={-1} aria-label="Journal" />
      </SidebarProvider>,
    )
    const journal = screen.getByRole('link', { name: 'Journal' })

    // Act
    fireEvent.click(journal)
    fireEvent.click(journal)

    // Assert
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('region', { name: 'Journal' })).toHaveFocus()
  })

  test('marks Settings as the current page and keeps Dashboard unmarked there', () => {
    // Arrange
    navigation.usePathname.mockReturnValue('/settings')
    navigation.useSearchParams.mockReturnValue(new URLSearchParams())

    // Act
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>,
    )

    // Assert
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    )
  })

  // Value: protects=the way back stays after "Manage categories" is closed, on every page of the account; fails_when=the news about categories only stand in that window; no_claim=Undo itself, which CategoryManageDialog.test.tsx has.
  test.each(['/home', '/settings'])(
    'the news about categories stand in the sidebar on %s',
    (pathname) => {
      // Arrange
      navigation.usePathname.mockReturnValue(pathname)
      navigation.useSearchParams.mockReturnValue(new URLSearchParams())

      // Act
      render(
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>,
      )

      // Assert
      expect(screen.getByText('Work is deleted.')).toBeVisible()
    },
  )

  test('on EXP+ the sidebar leaves the news about categories to the page, which has them near the change', () => {
    // Arrange
    navigation.usePathname.mockReturnValue('/exp')
    navigation.useSearchParams.mockReturnValue(new URLSearchParams())

    // Act
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>,
    )

    // Assert
    expect(screen.queryByText('Work is deleted.')).not.toBeInTheDocument()
  })

  test('links to Dashboard, Journal, EXP+ and Settings', () => {
    // Arrange
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>,
    )

    // Act
    const dashboard = screen.getByRole('link', { name: 'Dashboard' })
    const journal = screen.getByRole('link', { name: 'Journal' })
    const exp = screen.getByRole('link', { name: 'EXP+' })
    const settings = screen.getByRole('link', { name: 'Settings' })

    // Assert
    expect(dashboard).toHaveAttribute('href', '/home')
    expect(dashboard).toHaveAttribute('aria-current', 'page')
    expect(dashboard).toBeVisible()
    expect(journal).toHaveAttribute('href', '/home#journal')
    expect(exp).toHaveAttribute('href', '/exp')
    expect(settings).toHaveAttribute('href', '/settings')
    expect(screen.queryByRole('link', { name: /LiveEditor/i })).toBeNull()
  })
  test('opening Journal in another tab leaves the mobile sidebar open until a normal navigation', async () => {
    // Arrange
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(375)
    render(
      <SidebarProvider>
        <SidebarTrigger />
        <AppSidebar />
      </SidebarProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }))
    const link = await screen.findByRole('link', { name: 'Journal' })

    // Act
    fireEvent.click(link, { metaKey: true })

    // Assert
    expect(screen.getByRole('dialog', { name: 'Sidebar' })).toBeVisible()

    // Act
    fireEvent.click(link)

    // Assert
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Sidebar' })).toBeNull(),
    )
  })

  test.each([
    [
      '/home',
      'date=2026-11-18&search=reading&category=2',
      '/home?search=reading&category=2#journal',
    ],
    ['/home', 'search=reading&filter=', '/home?search=reading&filter=#journal'],
    ['/exp', 'search=reading&category=2', '/home#journal'],
  ])('links from %s?%s to %s', (pathname, query, expectedHref) => {
    // Arrange
    navigation.usePathname.mockReturnValue(pathname)
    navigation.useSearchParams.mockReturnValue(new URLSearchParams(query))

    // Act
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>,
    )

    // Assert
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute(
      'href',
      expectedHref,
    )
    expect(screen.getByRole('button', { name: 'Account' })).toBeVisible()
  })
})
