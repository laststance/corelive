import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { SidebarProvider } from '@/components/ui/sidebar'
import type { CategoryWithCount } from '@/server/schemas/category'

import { Category } from './Category'

const { create, currentCategories } = vi.hoisted(() => ({
  create: vi.fn(),
  currentCategories: { rows: [] as CategoryWithCount[] },
}))

const CATEGORIES: CategoryWithCount[] = [
  {
    id: 1,
    name: 'Work',
    color: 'rose',
    parentId: null,
    userId: 1,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
  },
  {
    id: 2,
    name: 'CoreLive',
    color: 'rose',
    parentId: 1,
    userId: 1,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
  },
  {
    id: 3,
    name: 'Learning',
    color: 'violet',
    parentId: null,
    userId: 1,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
  },
  {
    id: -123,
    name: 'Creating parent',
    color: 'blue',
    parentId: null,
    userId: 0,
    isDefault: false,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
  },
]

vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useSearchParams: () => new URLSearchParams(),
}))

const { queryClient } = vi.hoisted(() => ({ queryClient: {} }))
vi.mock('@tanstack/react-query', () => ({
  // The message about the last change belongs to the client of the account.
  useQueryClient: () => queryClient,
  useQuery: () => ({ data: { categories: currentCategories.rows } }),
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
  useSelectedCategory: () => [1, vi.fn()],
  useAutoSelectDefaultCategory: (): void => {},
}))

beforeEach(() => {
  currentCategories.rows = [...CATEGORIES]
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  create.mockReset()
})

test('sidebar creation offers only confirmed main categories as parents', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  // Act
  await user.click(screen.getByRole('combobox', { name: 'Inside' }))
  // Assert
  expect(screen.getByRole('option', { name: 'Work' })).toBeVisible()
  expect(screen.getByRole('option', { name: 'Learning' })).toBeVisible()
  expect(screen.queryByRole('option', { name: 'Creating parent' })).toBeNull()
  expect(screen.queryByRole('option', { name: 'CoreLive' })).toBeNull()
})

test('a parent removed during creation cannot be submitted by button or Enter', async () => {
  // Arrange
  const user = userEvent.setup()
  const view = render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  const name = screen.getByRole('textbox', { name: 'Category name' })
  await user.type(name, 'Design')
  await user.click(screen.getByRole('combobox', { name: 'Inside' }))
  await user.click(screen.getByRole('option', { name: 'Work' }))
  // Act
  currentCategories.rows = CATEGORIES.filter((category) => category.id !== 1)
  view.rerender(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  fireEvent.keyDown(name, { key: 'Enter', keyCode: 13 })
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  // Assert
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose an available main category.',
  )
  expect(create).not.toHaveBeenCalled()
})

test('a parent moved underneath another category cannot receive a third-level child', async () => {
  // Arrange
  const user = userEvent.setup()
  const view = render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  const name = screen.getByRole('textbox', { name: 'Category name' })
  await user.type(name, 'Design')
  await user.click(screen.getByRole('combobox', { name: 'Inside' }))
  await user.click(screen.getByRole('option', { name: 'Learning' }))
  // Act
  currentCategories.rows = CATEGORIES.map((category) =>
    category.id === 3 ? { ...category, parentId: 1 } : category,
  )
  view.rerender(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  fireEvent.keyDown(name, { key: 'Enter', keyCode: 13 })
  // Assert
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  expect(create).not.toHaveBeenCalled()
})

// Value: protects=a name being typed survives the late answer to an older one; fails_when=the first category arrives and closes the form of the second; no_claim=the list, which refreshes by itself.
test('a category that is created late leaves the form for the next one open', async () => {
  // Arrange
  const user = userEvent.setup()
  const answer = Promise.withResolvers<CategoryWithCount>()
  create.mockReturnValueOnce(answer.promise)
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  const add = screen.getByRole('button', { name: 'Add category' })
  await user.click(add)
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'Design{Enter}',
  )
  await user.keyboard('{Escape}')
  await user.click(add)
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'Music',
  )

  // Act
  await act(async () => answer.resolve({ ...CATEGORIES[0]!, id: 9 }))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Category name' })).toHaveValue(
    'Music',
  )
})

// Value: protects=a typed name survives Escape; fails_when=the form opens empty again; no_claim=a reload of the page.
test('a name that was typed and not saved is there when the form opens again', async () => {
  // Arrange
  const user = userEvent.setup()
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  const add = screen.getByRole('button', { name: 'Add category' })
  await user.click(add)
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'Music',
  )

  // Act
  await user.keyboard('{Escape}')
  await user.click(add)

  // Assert
  expect(screen.getByRole('textbox', { name: 'Category name' })).toHaveValue(
    'Music',
  )
})

// Value: protects=a good name is not called wrong when the server cannot save it; fails_when=the field turns red after a lost connection; no_claim=the message itself (useCategoryMutations.test.ts).
test('a name that could not be saved is not marked as wrong', async () => {
  // Arrange
  const user = userEvent.setup()
  create.mockRejectedValueOnce(new Error('Failed to fetch'))
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Add category' }))

  // Act
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'Music{Enter}',
  )

  // Assert
  expect(
    await screen.findByText(
      'Could not confirm the change. Look at the list, then try again.',
    ),
  ).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Category name' })).toBeValid()
})

test('a name that somebody emptied does not come back with an older failure', async () => {
  // Arrange
  const user = userEvent.setup()
  const answer = Promise.withResolvers<CategoryWithCount>()
  create.mockReturnValueOnce(answer.promise)
  render(
    <SidebarProvider>
      <Category onOpenManageAction={vi.fn()} />
    </SidebarProvider>,
  )
  const add = screen.getByRole('button', { name: 'Add category' })
  await user.click(add)
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'Design{Enter}',
  )
  await user.keyboard('{Escape}')
  await user.click(add)
  await user.type(
    screen.getByRole('textbox', { name: 'Category name' }),
    'M{Backspace}',
  )

  // Act
  await act(async () => answer.reject(new Error('Failed to fetch')))
  await user.keyboard('{Escape}')
  await user.click(add)

  // Assert
  expect(screen.getByRole('textbox', { name: 'Category name' })).toHaveValue('')
})
