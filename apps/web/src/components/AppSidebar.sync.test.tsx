import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import { broadcastCategorySync } from '@/lib/category-sync-channel'
import { orpc } from '@/lib/orpc/client-query'

import { AppSidebar } from './AppSidebar'

vi.mock('@clerk/nextjs', () => ({ useUser: () => ({ user: null }) }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/exp',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }))

// Value: protects=a page on a phone follows a category that another tab renames or deletes; fails_when=only an open
// list of categories listens, and on a phone it is not there; no_claim=what the page draws afterwards.
test('on a phone with a closed sidebar, the page hears that another tab changed a category', async () => {
  // Arrange
  const client = new QueryClient()
  const key = orpc.category.list.queryOptions({}).queryKey
  client.setQueryData(key, { categories: [] })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  expect(screen.queryByText('Manage categories')).not.toBeInTheDocument()

  // Act
  broadcastCategorySync()

  // Assert
  await vi.waitFor(() =>
    expect(client.getQueryState(key)?.isInvalidated).toBe(true),
  )
})
