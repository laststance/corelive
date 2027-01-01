import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import type { CategoryWithCount } from '@/server/schemas/category'

import { Category } from './Category'

const { select, create } = vi.hoisted(() => ({
  select: vi.fn(),
  create: vi.fn(),
}))
const CATEGORIES: CategoryWithCount[] = [
  {
    id: 1,
    name: 'Work',
    color: 'blue',
    parentId: null,
    userId: 1,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 1,
    completionCount: 1,
    _count: { todos: 0 },
  },
  {
    id: 2,
    name: 'CoreLive',
    color: 'blue',
    parentId: 1,
    userId: 1,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 3,
    completionCount: 3,
    _count: { todos: 0 },
  },
]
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
vi.mock('next/navigation', () => ({
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
const { failure } = vi.hoisted(() => ({
  failure: { current: null as object | null },
}))
const { queryClient } = vi.hoisted(() => ({ queryClient: { current: {} } }))
vi.mock('@tanstack/react-query', () => ({
  // The news and the typed name belong to the client of the account.
  useQueryClient: () => queryClient.current,
  useQuery: () => failure.current ?? { data: { categories: CATEGORIES } },
}))
vi.mock('@/lib/orpc/client-query', () => ({
  orpc: { category: { list: { queryOptions: () => ({}) } } },
}))
vi.mock('@/hooks/useCategoryMutations', () => ({
  useCategoryMutations: () => ({
    createMutation: { mutateAsync: create, isPending: false },
  }),
}))
vi.mock('@/hooks/useCategorySync', () => ({ useCategorySync: (): void => {} }))
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock('@/hooks/useSelectedCategory', () => ({
  useSelectedCategory: () => [1, select],
  useAutoSelectDefaultCategory: (): void => {},
}))

afterEach(() => {
  queryClient.current = {}
  cleanup()
  window.history.replaceState(null, '', '/')
  vi.clearAllMocks()
})

test('a category shows every completion its journal link opens, subcategories included', () => {
  // Arrange / Act — Work has 1 completion of its own and 3 in CoreLive.
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )

  // Assert
  expect(screen.getByText('4', { exact: false })).toHaveTextContent(
    '4 finished lines',
  )
  expect(screen.getByText('3', { exact: false })).toHaveTextContent(
    '3 finished lines',
  )
  // The tooltip says the same number as the badge.
  expect(screen.getByRole('link', { name: 'Work' })).toHaveAttribute(
    'title',
    'Work: 4 finished lines in all',
  )
})

test('choosing a category on Home brings the journal into view and focuses it', () => {
  // Arrange
  window.history.replaceState(null, '', '/home')
  const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
      <section id="journal" tabIndex={-1} aria-label="Journal" />
    </SidebarProvider>,
  )

  // Act
  fireEvent.click(screen.getByRole('link', { name: 'Work' }))

  // Assert
  expect(screen.getByRole('region', { name: 'Journal' })).toHaveFocus()
  expect(scrollIntoView).toHaveBeenCalledTimes(1)
})

test('sidebar links from Skill Tree open all lines of the category that their number counts', () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/skill-tree?date=2026-10-01&filter=pending&search=Release',
  )
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  const subcategories = screen.getByRole('list', { name: 'Work subcategories' })
  const child = within(subcategories).getByRole('link', {
    name: 'Work / CoreLive',
  })
  // Act
  fireEvent.click(child)
  // Assert
  expect(child).toBeVisible()
  expect(select).toHaveBeenCalledExactlyOnceWith(2)
  expect(child).toHaveAttribute('href', '/home?category=2#journal')
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()
})

test('sidebar highlights the category from the current journal URL and clears the highlight when it is removed', () => {
  // Arrange
  window.history.replaceState(null, '', '/home?category=2#journal')
  const sidebar = (
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>
  )
  const { rerender } = render(sidebar)
  const child = screen.getByRole('link', { name: 'Work / CoreLive' })
  expect(child).toHaveAttribute('aria-current', 'location')
  expect(screen.getByRole('link', { name: 'Work' })).not.toHaveAttribute(
    'aria-current',
  )

  // Act
  window.history.replaceState(null, '', '/home#journal')
  rerender(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )

  // Assert
  expect(child).not.toHaveAttribute('aria-current')
  expect(screen.getByRole('link', { name: 'Work' })).not.toHaveAttribute(
    'aria-current',
  )
})

test('sidebar category creation does not submit Japanese input while composition is active', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  const name = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.change(name, { target: { value: 'Design' } })
  // Act
  fireEvent.keyDown(name, { key: 'Enter', keyCode: 229, isComposing: true })
  // Assert
  expect(create).not.toHaveBeenCalled()
  await user.type(name, '{Enter}')
  expect(create).toHaveBeenCalledWith({
    name: 'Design',
    color: 'green',
    parentId: null,
  })
})

// Value: protects=an empty sidebar is explained and can be repaired; fails_when=a failed list looks like an account without categories; no_claim=the request itself.
test('categories that could not load say so and can be asked for again', async () => {
  // Arrange
  const refetch = vi.fn(async () => ({ isSuccess: true }))
  failure.current = {
    data: undefined,
    isError: true,
    isPaused: false,
    isFetching: false,
    refetch,
  }
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )

  // Act
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry categories' }),
  )

  // Assert
  expect(screen.getByText('Categories could not load.')).toHaveAttribute(
    'role',
    'status',
  )
  expect(refetch).toHaveBeenCalledTimes(1)
  failure.current = null
})
