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
import { setWaitingPress } from '@/lib/waitingPress'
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
  window.localStorage.clear()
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

// Value: protects=without a connection the page stays where it is, because it still shows every line; fails_when=a press jumps to a Journal of all categories; no_claim=the notice, which names the press.
test('a category that waits for the connection does not jump to the journal', () => {
  // Arrange: OfflineNotice hears the press first and notes it.
  window.history.replaceState(null, '', '/home')
  const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')
  const notePress = (): void => setWaitingPress('“Work”')
  document.addEventListener('click', notePress, true)
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
      <section id="journal" tabIndex={-1} aria-label="Journal" />
    </SidebarProvider>,
  )

  // Act
  fireEvent.click(screen.getByRole('link', { name: 'Work' }))

  // Assert
  expect(screen.getByRole('region', { name: 'Journal' })).not.toHaveFocus()
  expect(scrollIntoView).not.toHaveBeenCalled()
  document.removeEventListener('click', notePress, true)
  setWaitingPress(null)
})

test('sidebar links from EXP+ open all lines of the category that their number counts', () => {
  // Arrange
  window.history.replaceState(
    null,
    '',
    '/exp?date=2026-10-01&filter=pending&search=Release',
  )
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Categories' }))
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

// Value: protects=each name stands once on EXP+, and one press brings the list back for good; fails_when=the list is open there at first, the choice is forgotten, or the list folds on another page; no_claim=the message with Undo, which stands outside of this list.
test('the categories are folded on EXP+ until somebody opens them, and open on every other page', () => {
  // Arrange
  window.history.replaceState(null, '', '/exp')
  const show = () =>
    render(
      <SidebarProvider>
        <Category onOpenManageAction={vi.fn()} />
      </SidebarProvider>,
    )
  show()
  const heading = screen.getByRole('button', { name: 'Categories' })
  expect(heading).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('link', { name: 'Work' })).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Manage categories' }),
  ).not.toBeInTheDocument()

  // Act
  fireEvent.click(heading)

  // Assert
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Manage categories' }),
  ).toBeVisible()

  // Act: a visit later, the choice is still there.
  cleanup()
  show()

  // Assert
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()

  // Act: folded again, it is only folded here.
  fireEvent.click(screen.getByRole('button', { name: 'Categories all years' }))
  expect(screen.queryByRole('link', { name: 'Work' })).not.toBeInTheDocument()
  cleanup()
  window.history.replaceState(null, '', '/home')
  show()

  // Assert
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()
  expect(
    screen.queryByRole('button', { name: /^Categories/ }),
  ).not.toBeInTheDocument()
})

// Value: protects=a typed name; fails_when=a press beside the small form throws the name away, or Cancel leaves it there for the next time; no_claim=the saving.
test('a press beside the form of a new category keeps the typed name, and Cancel throws it away', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
      <p>Beside it</p>
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Garden')

  // Act
  await user.click(screen.getByText('Beside it'))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Garden')

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Add category' }))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('')
})

test('the folded categories also open when the storage of the browser is full', () => {
  // Arrange
  window.history.replaceState(null, '', '/exp')
  const full = {
    getItem: () => null,
    removeItem: () => undefined,
    setItem: (): void => {
      throw new DOMException('full', 'QuotaExceededError')
    },
  }
  const storage = vi
    .spyOn(window, 'localStorage', 'get')
    .mockReturnValue(full as unknown as Storage)
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Categories' }))

  // Assert
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Categories/ }))
  storage.mockRestore()
})

test('the folded categories also open in a browser that keeps nothing', () => {
  // Arrange
  window.history.replaceState(null, '', '/exp')
  const refuse = vi
    .spyOn(window, 'localStorage', 'get')
    .mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Categories' }))

  // Assert
  expect(screen.getByRole('link', { name: 'Work' })).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('button', { name: /^Categories/ }))

  // Assert
  expect(screen.queryByRole('link', { name: 'Work' })).not.toBeInTheDocument()
  refuse.mockRestore()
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
