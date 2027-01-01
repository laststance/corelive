/**
 * @fileoverview The dialog runs on the real {@link useCategoryMutations}, the
 * real TanStack cache and the real oRPC client; MSW answers `/api/orpc/*`.
 * Assertions read the server's table, not a spy —
 * a stubbed mutation would report the call and prove nothing landed.
 */
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest'

import type * as CategorySyncModule from '@/lib/category-sync-channel'
import { orpc } from '@/lib/orpc/client-query'
import type { CategoryWithCount } from '@/server/schemas/category'
import {
  armNetworkFailure,
  holdRequests,
  orpcServer,
  readCategories,
  resetOrpcServer,
} from '@/test/orpcServer'

import { CategoryManageDialog } from './CategoryManageDialog'

// Clerk is the auth boundary, not the API: without this the dialog's query
// never enables and MSW is never reached.
vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))

vi.mock('@/lib/category-sync-channel', async (importOriginal) => ({
  ...(await importOriginal<typeof CategorySyncModule>()),
  broadcastCategorySync: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

/**
 * Builds a category list row with the fields the dialog actually reads.
 * @param overrides - Fields to change on top of a plain non-default category.
 * @returns One `CategoryWithCount`.
 * @example
 * buildCategory({ id: 1, name: 'General', isDefault: true })
 */
function buildCategory(
  overrides: Partial<CategoryWithCount> = {},
): CategoryWithCount {
  return {
    id: 12,
    name: 'Work',
    color: 'blue',
    isDefault: false,
    userId: 1,
    parentId: null,
    recordCount: 0,
    completionCount: 0,
    _count: { todos: 0 },
    createdAt: new Date('2026-09-07T00:00:00.000Z'),
    updatedAt: new Date('2026-09-07T00:00:00.000Z'),
    ...overrides,
  }
}

const defaultCategory = buildCategory({
  id: 1,
  name: 'General',
  isDefault: true,
})

/**
 * Opens the dialog over a server holding the given rows and waits for the list
 * to arrive, so no spec asserts against an empty first render.
 * @param categories - Rows the fake `category.list` should return.
 * @returns Nothing; resolves once the last row is on screen.
 * @example
 * await renderDialog([defaultCategory, buildCategory()])
 */
async function renderDialog(
  categories: CategoryWithCount[] = [defaultCategory],
) {
  resetOrpcServer(categories)
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  const onOpenChange = vi.fn()
  render(<CategoryManageDialog open onOpenChange={onOpenChange} />, { wrapper })
  const lastCategory = categories.at(-1)
  const parent = categories.find(
    (category) => category.id === lastCategory?.parentId,
  )
  const lastRowName =
    lastCategory && parent
      ? `${parent.name} / ${lastCategory.name}`
      : lastCategory?.name
  if (lastRowName)
    await screen.findByRole('button', {
      name: `Edit ${lastRowName}`,
    })
  return { queryClient, onOpenChange }
}

/** Opens the form for a new category; it waits behind its button. */
const openNewForm = async (
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> =>
  user.click(screen.getByRole('button', { name: 'New category' }))

/** Opens the question of deletion, which stands with everything else about the category. */
const askToDelete = async (
  user: ReturnType<typeof userEvent.setup>,
  path: string,
): Promise<void> => {
  await user.click(screen.getByRole('button', { name: `Edit ${path}` }))
  await user.click(screen.getByRole('button', { name: `Delete ${path}` }))
}

/** Opens the form for a subcategory from its main category. */
const openSubcategoryForm = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<void> => {
  await user.click(screen.getByRole('button', { name: `Edit ${name}` }))
  await user.click(
    screen.getByRole('button', { name: `Add subcategory to ${name}` }),
  )
}

beforeAll(() => orpcServer.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  onlineManager.setOnline(true)
  orpcServer.resetHandlers()
})
afterAll(() => orpcServer.close())

beforeEach(() => {
  vi.clearAllMocks()
  resetOrpcServer()
})

describe('CategoryManageDialog create row', () => {
  test('adds the typed category when Add is clicked', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog()
    await openNewForm(user)

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Reading')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    // Assert — stored server-side with the first color no main category uses.
    await waitFor(() => {
      expect(
        readCategories().find((category) => category.name === 'Reading'),
      ).toMatchObject({ color: 'green', isDefault: false })
    })
  })

  test('adds the typed category when Enter is pressed', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog()
    await openNewForm(user)

    // Act
    await user.type(
      screen.getByRole('textbox', { name: 'Name' }),
      'Reading{Enter}',
    )

    // Assert
    await waitFor(() => {
      expect(readCategories().map((category) => category.name)).toContain(
        'Reading',
      )
    })
  })

  test('retains the name until creation is confirmed', async () => {
    // Arrange — the add is optimistic, so a round trip must not gate the clear.
    const user = userEvent.setup()
    await renderDialog()
    await openNewForm(user)
    const release = holdRequests()
    const field = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Name',
    })

    // Act
    await user.type(field, 'Reading{Enter}')

    // Assert — still empty while the create is in flight.
    expect(field.value).toBe('Reading')
    expect(field).toBeDisabled()

    // Drain the held write inside its own test, or it lands in the next one's table.
    release()
    await waitFor(() => {
      expect(readCategories().map((category) => category.name)).toContain(
        'Reading',
      )
    })
  })

  test('refuses a name that is only whitespace', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog()
    await openNewForm(user)

    // Act
    await user.type(screen.getByRole('textbox', { name: 'Name' }), '   {Enter}')

    // Assert
    expect(readCategories()).toHaveLength(1)
  })
})

describe('CategoryManageDialog row actions', () => {
  test('leaves a category still being created uneditable until it has a real id', async () => {
    // Arrange — a create that never settles, so the optimistic row minted with
    // `id: -Date.now()` stays on screen. The server answers NOT_FOUND to those,
    // which change 1 would surface as "Category not found" on a fresh row.
    const user = userEvent.setup()
    await renderDialog([defaultCategory])
    await openNewForm(user)
    const release = holdRequests()

    // Act
    await user.type(
      screen.getByRole('textbox', { name: 'Name' }),
      'Reading{Enter}',
    )

    // Assert — the row is visible but inert; a settled row keeps both controls.
    expect(
      await screen.findByText(
        (_content, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === 'Reading — Creating…',
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: 'Edit Reading' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Delete Reading' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit General' })).toBeVisible()

    // …and the same row becomes editable the moment the server assigns its id.
    release()
    expect(
      await screen.findByRole('button', { name: 'Edit Reading' }),
    ).toBeVisible()
  })

  test('keeps the default category undeletable', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit General' }))

    // Assert
    expect(
      screen.queryByRole('button', { name: 'Delete General' }),
    ).not.toBeInTheDocument()

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit Work' }))

    // Assert
    expect(screen.getByRole('button', { name: 'Delete Work' })).toBeVisible()
  })

  test('lets the default category be recolored but never renamed', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit General' }))
    const renameBox = screen.queryByRole('textbox', { name: 'Name' })
    const editor = screen.getByRole('button', { name: 'Save changes' })
      .parentElement?.parentElement
    if (!editor) throw new Error('Inline editor missing')
    await user.click(
      within(editor).getByRole('button', { name: 'Select violet color' }),
    )
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    // Assert — edit mode offered no rename box, and only the color changed.
    expect(renameBox).not.toBeInTheDocument()
    await waitFor(() => {
      expect(readCategories()[0]).toMatchObject({
        name: 'General',
        color: 'violet',
      })
    })
  })

  test('renames a category through to the server', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit Work' }))
    await user.clear(screen.getByDisplayValue('Work'))
    await user.type(
      screen.getByRole('textbox', { name: 'Name' }),
      'Reading{Enter}',
    )

    // Assert
    await waitFor(() => {
      expect(readCategories().map((category) => category.name)).toEqual([
        'General',
        'Reading',
      ])
    })
  })

  test('names the real default category in the delete confirmation', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      buildCategory({ id: 1, name: 'Today', isDefault: true }),
      buildCategory({ recordCount: 2, completionCount: 2 }),
    ])

    // Act
    await askToDelete(user, 'Work')

    // Assert — the real default's name, not "the default category". Scoped to
    // the confirmation: "Today" is also a row in the list behind it.
    const confirmation = await screen.findByRole('alertdialog')
    expect(
      within(confirmation).getByText(
        /The 2 finished lines in it go to Today\./,
      ),
    ).toBeVisible()
    expect(
      within(confirmation).getByRole('combobox', {
        name: 'Move finished lines to',
      }),
    ).toHaveTextContent('Today')
  })
})

describe('two-level category organization', () => {
  test('creates a subcategory beneath the chosen parent with its inherited color', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory({ color: 'amber' })])
    // Act
    await openSubcategoryForm(user, 'Work')
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'CoreLive')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    // Assert
    await waitFor(() =>
      expect(
        readCategories().find((category) => category.name === 'CoreLive'),
      ).toMatchObject({ parentId: 12, color: 'amber' }),
    )
    expect(
      await screen.findByRole('button', { name: 'Edit Work / CoreLive' }),
    ).toBeVisible()
  })

  test('pressing add on the same category again puts the form back under it', async () => {
    // Arrange — choose Work, then change the parent by hand.
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])
    await openSubcategoryForm(user, 'Work')
    await user.click(screen.getByRole('combobox', { name: 'Inside' }))
    await user.click(screen.getByRole('option', { name: 'Top level' }))

    // Act
    await openSubcategoryForm(user, 'Work')

    // Assert
    expect(screen.getByRole('combobox', { name: 'Inside' })).toHaveTextContent(
      'Work',
    )
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  })

  test('a finished creation leaves a form opened meanwhile, and its typed name, alone', async () => {
    // Arrange — the first creation is still on its way.
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])
    await openNewForm(user)
    const release = holdRequests()
    await user.type(
      screen.getByRole('textbox', { name: 'Name' }),
      'Reading{Enter}',
    )
    await openSubcategoryForm(user, 'Work')
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'CoreLive')

    // Act
    release()
    await waitFor(() =>
      expect(readCategories().map(({ name }) => name)).toContain('Reading'),
    )
    await screen.findByRole('button', { name: 'Edit Reading' })

    // Assert
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(
      'CoreLive',
    )
    expect(screen.getByRole('combobox', { name: 'Inside' })).toHaveTextContent(
      'Work',
    )
  })

  test('retains failed creation input for an explicit retry', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])
    await openNewForm(user)
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Reading')
    armNetworkFailure()
    // Act
    await user.click(screen.getByRole('button', { name: 'Create' }))
    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not confirm',
    )
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Reading')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() =>
      expect(
        readCategories().find((category) => category.name === 'Reading'),
      ).toMatchObject({ parentId: null }),
    )
  })

  test('previews and promotes children when the parent is deleted', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory({ recordCount: 1, completionCount: 1 }),
      buildCategory({ id: 13, name: 'CoreLive', parentId: 12, recordCount: 3 }),
    ])
    // Act
    await askToDelete(user, 'Work')
    // Assert
    const confirmation = screen.getByRole('alertdialog')
    expect(
      within(confirmation).getByText(
        /No line is deleted\. The 1 finished line directly in it goes to General\./,
      ),
    ).toBeVisible()
    expect(
      within(confirmation).getByText(
        'CoreLive moves to the top level and keeps its lines.',
      ),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(
        readCategories().map((category) => [category.id, category.parentId]),
      ).toEqual([
        [1, null],
        [13, null],
      ]),
    )
  })

  test('deleting a child defaults its entries to the parent', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory(),
      buildCategory({
        id: 13,
        name: 'CoreLive',
        parentId: 12,
        completionCount: 3,
      }),
    ])
    // Act
    await askToDelete(user, 'Work / CoreLive')
    // Assert
    expect(
      screen.getByRole('combobox', { name: 'Move finished lines to' }),
    ).toHaveTextContent('Work')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(readCategories().map((category) => category.id)).toEqual([1, 12]),
    )
  })

  test('blocks parent deletion when promotion would create a duplicate main category', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory(),
      buildCategory({ id: 13, name: 'CoreLive', parentId: 12 }),
      buildCategory({ id: 14, name: 'CoreLive' }),
    ])
    // Act
    await askToDelete(user, 'Work')
    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Rename these subcategories before deleting: CoreLive',
    )
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(readCategories()).toHaveLength(4)
  })

  test('moves a child to a main category', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory(),
      buildCategory({ id: 13, name: 'CoreLive', parentId: 12 }),
    ])
    // Act
    await user.click(
      screen.getByRole('button', { name: 'Edit Work / CoreLive' }),
    )
    const editor = screen.getByRole('button', { name: 'Save changes' })
      .parentElement?.parentElement
    if (!editor) throw new Error('Missing inline editor')
    await user.click(within(editor).getByRole('combobox', { name: 'Inside' }))
    await user.click(screen.getByRole('option', { name: 'Top level' }))
    // Assert
    expect(screen.getByText('Its finished lines move along.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(
        readCategories().find((category) => category.id === 13),
      ).toMatchObject({ parentId: null, name: 'CoreLive' }),
    )
  })
})

test('keyboard Enter chooses an edit color without submitting the category prematurely', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const editor = screen.getByRole('button', { name: 'Save changes' })
    .parentElement?.parentElement
  if (!editor) throw new Error('Missing inline editor')
  const color = within(editor).getByRole('button', {
    name: 'Select green color',
  })
  color.focus()
  // Act
  await user.keyboard('{Enter}')
  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toBeVisible()
  expect(readCategories().find((category) => category.id === 12)?.color).toBe(
    'blue',
  )
  expect(color).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() =>
    expect(readCategories().find((category) => category.id === 12)?.color).toBe(
      'green',
    ),
  )
})

test('returns focus and allows Escape after the category being edited disappears', async () => {
  // Arrange
  const user = userEvent.setup()
  const { queryClient, onOpenChange } = await renderDialog([
    defaultCategory,
    buildCategory(),
  ])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  // Act
  resetOrpcServer([defaultCategory])
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.category.list.key() })
  })
  // Assert
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'This category is no longer available.',
    ),
  )
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'New category' })).toHaveFocus(),
  )
  await user.keyboard('{Escape}')
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

describe('CategoryManageDialog deletion', () => {
  /**
   * Opens the delete confirmation for Work over a table that also holds Reading.
   * @returns The user-event driver.
   * @example
   * const user = await openDeleteConfirmationForWork()
   */
  async function openDeleteConfirmationForWork() {
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory({ recordCount: 2, completionCount: 2 }),
      buildCategory({ id: 13, name: 'Reading' }),
    ])
    await askToDelete(user, 'Work')
    return user
  }

  test('tells the visitor that desktop writing stays on each Mac and they choose where to keep it after sync', async () => {
    // Arrange
    await openDeleteConfirmationForWork()

    // Act
    const confirmation = screen.getByRole('alertdialog')

    // Assert
    expect(
      within(confirmation).getByText(
        'No line is deleted. The 2 finished lines in it go to General.',
      ),
    ).toBeVisible()
    expect(
      within(confirmation).getByText(
        'A note in this category stays on your Mac, and CoreLive asks you there where to keep it.',
      ),
    ).toBeVisible()
  })

  test('deletes through category.delete exactly once without touching browser storage', async () => {
    // Arrange
    const user = await openDeleteConfirmationForWork()
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    // Assert
    await waitFor(() => {
      expect(readCategories().map((category) => category.name)).toEqual([
        'General',
        'Reading',
      ])
    })
    expect(getItem).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    getItem.mockRestore()
    setItem.mockRestore()
  })

  test('shows Deleting and disables the button while the delete is pending', async () => {
    // Arrange
    const user = await openDeleteConfirmationForWork()
    const release = holdRequests()

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    // Assert
    const pending = await screen.findByRole('button', { name: 'Deleting…' })
    expect(pending).toBeDisabled()
    release()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  test('keeps the chosen destination and lets the visitor retry after a failed delete', async () => {
    // Arrange
    const user = await openDeleteConfirmationForWork()
    await user.click(
      screen.getByRole('combobox', { name: 'Move finished lines to' }),
    )
    await user.click(screen.getByRole('option', { name: 'Reading' }))
    armNetworkFailure()

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not confirm the change',
    )
    expect(
      screen.getByRole('combobox', { name: 'Move finished lines to' }),
    ).toHaveTextContent('Reading')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => {
      expect(readCategories().map((category) => category.name)).toEqual([
        'General',
        'Reading',
      ])
    })
  })

  test('says that it was deleted already when a retried delete finds the category gone', async () => {
    // Arrange: the first attempt succeeded but its response was lost, so the
    // dialog still lists Work while the server no longer does.
    const user = await openDeleteConfirmationForWork()
    resetOrpcServer([
      defaultCategory,
      buildCategory({ id: 13, name: 'Reading' }),
    ])

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    // Assert
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByText('Work was deleted already.')).toBeVisible()
    expect(toast.error).not.toHaveBeenCalled()
  })

  test('asks for another destination when the chosen one vanished, and deletes nothing until then', async () => {
    // Arrange
    const user = await openDeleteConfirmationForWork()
    await user.click(
      screen.getByRole('combobox', { name: 'Move finished lines to' }),
    )
    await user.click(screen.getByRole('option', { name: 'Reading' }))
    resetOrpcServer([
      defaultCategory,
      buildCategory({ recordCount: 2, completionCount: 2 }),
    ])

    // Act
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Reading is gone by now. Choose another category for the lines. Nothing was deleted.',
    )
    // The one message stands in the question itself.
    expect(toast.error).not.toHaveBeenCalled()
    const destination = screen.getByRole('combobox', {
      name: 'Move finished lines to',
    })
    expect(destination).toHaveTextContent('Choose a category…')
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    await waitFor(() => expect(destination).toHaveFocus())
    await user.click(destination)
    await user.click(screen.getByRole('option', { name: 'General' }))
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
  })
})

test('closing the manager returns focus to the button that opened it', async () => {
  // Arrange
  resetOrpcServer([defaultCategory])
  const user = userEvent.setup()
  const Host = () => {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Manage categories
        </button>
        <CategoryManageDialog open={open} onOpenChange={setOpen} />
      </>
    )
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Host />
    </QueryClientProvider>,
  )
  const button = screen.getByRole('button', { name: 'Manage categories' })
  await user.click(button)
  expect(screen.getByRole('dialog')).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(button).toHaveFocus())
})

// Value: protects="+" always shows the form it promises; fails_when=an open editor hides the form for the new subcategory; no_claim=the typed text of the editor, which another pencil drops too.
test('adding a subcategory while another category is edited shows its form', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'Home' }),
  ])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))

  // Act
  await openSubcategoryForm(user, 'Home')

  // Assert
  expect(
    screen.getByRole('heading', { name: 'New category in Home' }),
  ).toBeVisible()
  expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(1)
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('')
})

// Value: protects=the message counts only lines that the journal shows; fails_when=open tasks of an old app count as finished lines; no_claim=the move on the server.
test('deleting a category without finished lines does not claim that lines moved', async () => {
  // Arrange: one open task of the old web app belongs to it.
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory({ recordCount: 1, completionCount: 0, _count: { todos: 1 } }),
  ])
  await askToDelete(user, 'Work')
  expect(screen.getByRole('alertdialog')).toHaveTextContent(
    'It has no finished lines.',
  )
  expect(
    within(screen.getByRole('alertdialog')).queryByRole('combobox'),
  ).toBeNull()

  // Act
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: /^Delete/,
    }),
  )

  // Assert
  expect(await screen.findByText('Work is deleted.')).toBeVisible()
})

// Value: protects=a typed name is never thrown away by a press on something else; fails_when=another pencil or "+" closes the form without a word; no_claim=closing the dialog with its cross.
test('a change that is not saved stays when another category is pressed', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'Home' }),
  ])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' and study')

  // Act
  await user.click(screen.getByRole('button', { name: 'Edit Home' }))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Work and study',
  )
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This change is not saved. Save or cancel it first.',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel editing' }))
  await user.click(screen.getByRole('button', { name: 'Edit Home' }))

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Home')
})

// Value: protects=the keyboard keeps its place after a question that was answered with no; fails_when=the focus falls to the page; no_claim=the place after a deletion, which the message has.
test('cancelling the deletion of a category returns to its button', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const remove = screen.getByRole('button', { name: 'Delete Work' })
  await user.click(remove)

  // Act
  await user.click(
    within(screen.getByRole('alertdialog')).getByRole('button', {
      name: 'Cancel',
    }),
  )

  // Assert
  await waitFor(() => expect(remove).toHaveFocus())
})

describe('the way back after a change of the categories', () => {
  // Value: protects=a deletion is no one-way street; fails_when=Undo is missing, or the category comes back without its subcategories; no_claim=the lines on the real server, which categoryRestore.test.ts has.
  test('a deleted category comes back with Undo, with its subcategories', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([
      defaultCategory,
      buildCategory({ completionCount: 2 }),
      buildCategory({ id: 13, name: 'CoreLive', parentId: 12 }),
    ])
    await askToDelete(user, 'Work')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(
      await screen.findByText(
        'Work is deleted. Its 2 finished lines are in General now.',
      ),
    ).toBeVisible()

    // Act
    await user.click(screen.getByRole('button', { name: 'Undo' }))

    // Assert
    expect(
      await screen.findByText('Work is back with its 2 finished lines.'),
    ).toBeVisible()
    expect(readCategories()[1]).toMatchObject({ completionCount: 2 })
    expect(readCategories().map(({ id, parentId }) => [id, parentId])).toEqual([
      [1, null],
      [12, null],
      [13, 12],
    ])
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  // Value: protects=a wrong name, color or place is one press away from the old one; fails_when=Undo leaves a part of the change; no_claim=a change of two categories.
  test('a changed category is as before after Undo', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])
    await user.click(screen.getByRole('button', { name: 'Edit Work' }))
    await user.clear(screen.getByRole('textbox', { name: 'Name' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Jobs')
    await user.click(screen.getByRole('button', { name: 'Select rose color' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(
      await screen.findByText('Work is called Jobs now. It has a new color.'),
    ).toBeVisible()
    expect(readCategories()[1]).toMatchObject({ name: 'Jobs', color: 'rose' })

    // Act
    await user.click(screen.getByRole('button', { name: 'Undo' }))

    // Assert
    expect(await screen.findByText('Work is as it was before.')).toBeVisible()
    expect(readCategories()[1]).toMatchObject({ name: 'Work', color: 'blue' })
  })

  // Value: protects=an Undo that did not work says so and can be pressed again; fails_when=the button goes away with the failure; no_claim=the words of every refusal.
  test('an Undo that did not reach the server can be pressed again', async () => {
    // Arrange
    const user = userEvent.setup()
    await renderDialog([defaultCategory, buildCategory()])
    await askToDelete(user, 'Work')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText('Work is deleted.')
    armNetworkFailure()

    // Act
    await user.click(screen.getByRole('button', { name: 'Undo' }))

    // Assert
    expect(await screen.findByText(/^Could not confirm/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('Work is back.')).toBeVisible()
    expect(toast.error).not.toHaveBeenCalled()
  })
})

// Value: protects=nobody is locked in while the connection is gone; fails_when=the question waits for the connection, or the deletion is sent later; no_claim=a connection that breaks after the request left.
test('without a connection a deletion is refused at once and can be closed', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await askToDelete(user, 'Work')
  onlineManager.setOnline(false)

  // Act
  await user.click(screen.getByRole('button', { name: 'Delete' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'You are offline. Nothing was changed.',
  )
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  onlineManager.setOnline(true)
  expect(readCategories()).toHaveLength(2)
})

// Value: protects=Escape and the cross do not throw a change away without a word; fails_when=the dialog closes with a changed name in it; no_claim=closing the browser tab.
test('Escape and the cross ask for a changed name first', async () => {
  // Arrange
  const user = userEvent.setup()
  const { onOpenChange } = await renderDialog([
    defaultCategory,
    buildCategory(),
  ])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' and study')

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'This change is not saved. Save or cancel it first.',
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // Assert
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Work and study',
  )
})

// Value: protects=a slow answer closes only its own form; fails_when=the name that is typed for another category goes away with it; no_claim=the focus, which stays where the person is.
test('a change that is saved late does not close the form of another category', async () => {
  // Arrange: Work is on its way to the server when the person cancels and goes on with Home.
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'Home' }),
  ])
  const release = holdRequests()
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.type(
    screen.getByRole('textbox', { name: 'Name' }),
    ' and study{Enter}',
  )
  await user.click(screen.getByRole('button', { name: 'Cancel editing' }))
  await user.click(screen.getByRole('button', { name: 'Edit Home' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' and garden')

  // Act
  release()
  await screen.findByText('Work is called Work and study now.')

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Home and garden',
  )
})

// Value: protects=Undo never writes over what a Mac has changed since; fails_when=the old color comes back although somebody chose a third one; no_claim=two changes in the same moment, where the last one wins.
test('Undo leaves a category alone that was changed again since', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.click(screen.getByRole('button', { name: 'Select rose color' }))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText('Work has a new color.')
  resetOrpcServer([defaultCategory, buildCategory({ color: 'violet' })])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText(
      'Nothing was undone, because the category was changed again since.',
    ),
  ).toBeVisible()
  expect(readCategories()[1]).toMatchObject({ color: 'violet' })
})

// Value: protects=a change of one thing sends one thing; fails_when=an old name is written over the new one of a Mac; no_claim=how the server merges.
test('a new color does not write the name again', async () => {
  // Arrange: a Mac renames the category while its form is open here.
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.click(screen.getByRole('button', { name: 'Select rose color' }))
  resetOrpcServer([defaultCategory, buildCategory({ name: 'Jobs' })])

  // Act
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  // Assert
  await waitFor(() =>
    expect(readCategories()[1]).toMatchObject({ name: 'Jobs', color: 'rose' }),
  )
})

// Value: protects=each change of the visit has its way back; fails_when=the second deletion takes the Undo of the first away; no_claim=changes of another visit.
test('two deletions can both be taken back, one after the other', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'Home' }),
  ])
  await askToDelete(user, 'Work')
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await screen.findByText('Work is deleted.')
  await askToDelete(user, 'Home')
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await screen.findByText('Home is deleted.')

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Home is back.')).toBeVisible()
  expect(screen.getByText('Before that: Work is deleted.')).toBeVisible()

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText('Work is back.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(readCategories().map(({ name }) => name)).toEqual([
    'General',
    'Work',
    'Home',
  ])
})

// Value: protects=an empty category can always be deleted; fails_when=it asks for a place for lines that do not exist, because its parent is gone; no_claim=which place the server takes.
test('an empty category is deleted without a place for its lines, also when its parent is gone', async () => {
  // Arrange: another tab has deleted Work while this list still shows it.
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'CoreLive', parentId: 12 }),
  ])
  resetOrpcServer([
    defaultCategory,
    buildCategory({ id: 13, name: 'CoreLive', parentId: null }),
  ])

  // Act
  await askToDelete(user, 'Work / CoreLive')
  await user.click(screen.getByRole('button', { name: 'Delete' }))

  // Assert
  expect(await screen.findByText('CoreLive is deleted.')).toBeVisible()
})

// Value: protects=the first Escape leaves the form, not the window; fails_when=one Escape closes both, and the person has to find the category again; no_claim=an open list, which closes itself first.
test('Escape closes an unchanged form first, and the window after that', async () => {
  // Arrange
  const user = userEvent.setup()
  const { onOpenChange } = await renderDialog([
    defaultCategory,
    buildCategory(),
  ])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Edit Work' })).toHaveFocus()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

// Value: protects=a name that a Mac gives meanwhile stays; fails_when=the list arrives with the new name while the form is open, and Save sends the old one; no_claim=two people who both change the name.
test('a name that changed elsewhere while the form was open is not written back', async () => {
  // Arrange: the list with the new name arrives before Save.
  const user = userEvent.setup()
  const { queryClient } = await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.click(screen.getByRole('button', { name: 'Select rose color' }))
  resetOrpcServer([defaultCategory, buildCategory({ name: 'Jobs' })])
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.category.list.key() })
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  // Assert
  expect(await screen.findByText('Jobs has a new color.')).toBeVisible()
  expect(readCategories()[1]).toMatchObject({ name: 'Jobs', color: 'rose' })
})

// Value: protects=what is typed the second time; fails_when=the late answer to the first time closes the form that was opened again; no_claim=which of the two names wins on the server.
test('a late answer does not close the same category that was opened again', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  const release = holdRequests()
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.type(
    screen.getByRole('textbox', { name: 'Name' }),
    ' and study{Enter}',
  )
  await user.click(screen.getByRole('button', { name: 'Cancel editing' }))
  await user.click(screen.getByRole('button', { name: 'Edit Work and study' }))
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Jobs')

  // Act
  release()
  await screen.findByText('Work is called Work and study now.')

  // Assert
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Jobs')
})

// Value: protects=an Undo that is over does not block the ones before it; fails_when=the same button refuses for ever; no_claim=an Undo without a connection, which can be pressed again.
test('an Undo that somebody else has done already makes room for the one before it', async () => {
  // Arrange: two deletions, and Home comes back in another tab.
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory(),
    buildCategory({ id: 13, name: 'Home' }),
  ])
  for (const name of ['Work', 'Home']) {
    await askToDelete(user, name)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText(`${name} is deleted.`)
  }
  resetOrpcServer([defaultCategory, buildCategory({ id: 13, name: 'Home' })])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText(
      'Nothing was undone, because Home was brought back elsewhere.',
    ),
  ).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await screen.findByText('Work is back.')).toBeVisible()
})

// Value: protects=a category that got lines is never deleted without a question; fails_when=the Undo of its creation removes it; no_claim=the lines on the real server, which categoryRestore.test.ts has.
test('the Undo of a new category leaves it alone when there is something in it by now', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory])
  await openNewForm(user)
  await user.type(
    screen.getByRole('textbox', { name: 'Name' }),
    'Reading{Enter}',
  )
  await screen.findByText('Reading is added.')
  resetOrpcServer([
    defaultCategory,
    buildCategory({
      id: 2,
      name: 'Reading',
      recordCount: 1,
      completionCount: 1,
    }),
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(
    await screen.findByText(
      'Reading stays, because it was changed or got something in it since.',
    ),
  ).toBeVisible()
  expect(readCategories()).toHaveLength(2)
})

// Value: protects=a good name is not blamed for a lost connection; fails_when=the reason of a failed save stands at the field of the name; no_claim=its place on the screen, which browser QA covers.
test('a save without an answer does not say that the name is wrong', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const name = screen.getByRole('textbox', { name: 'Name' })
  await user.type(name, ' and study')
  armNetworkFailure()

  // Act
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  // Assert: one message, and the field is not described by it.
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not confirm the change. Look at the list, then try again.',
  )
  expect(name).not.toHaveAttribute('aria-invalid')
  expect(name).not.toHaveAccessibleDescription()
  expect(name).toHaveValue('Work and study')
})

// Value: protects=Enter on an empty name gets an answer; fails_when=nothing happens and nobody knows why; no_claim=Save, which is off without a name.
test('Enter on an empty name asks for one', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const name = screen.getByRole('textbox', { name: 'Name' })

  // Act
  await user.clear(name)
  await user.type(name, '{Enter}')

  // Assert
  expect(name).toHaveAccessibleDescription('Enter a category name.')
  expect(readCategories()[1]).toMatchObject({ name: 'Work' })
})

// Value: protects=an old name that is taken does not block the steps before it; fails_when=the same refusal comes for ever; no_claim=the words of the server.
test('an Undo whose old name is taken by now says so and makes room', async () => {
  // Arrange: Home is added, Work becomes Jobs, and another tab makes a new Work.
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const name = screen.getByRole('textbox', { name: 'Name' })
  await user.clear(name)
  await user.type(name, 'Jobs{Enter}')
  await screen.findByText('Work is called Jobs now.')
  resetOrpcServer([
    defaultCategory,
    buildCategory({ name: 'Jobs' }),
    buildCategory({ id: 13, name: 'Work' }),
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Undo' }))

  // Assert
  expect(await screen.findByText(/^Nothing was undone\. /)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(readCategories()[1]).toMatchObject({ name: 'Jobs' })
})

// Value: protects=the name that a Mac gives meanwhile, and the way back to it; fails_when=Save writes over it, and Undo brings a name back that was never there; no_claim=two changes of different parts, which both stay.
test('a name that somebody else has changed meanwhile is not written over', async () => {
  // Arrange: Work is Clients by now, and this page does not know it.
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  const name = screen.getByRole('textbox', { name: 'Name' })
  await user.clear(name)
  await user.type(name, 'Jobs')
  resetOrpcServer([defaultCategory, buildCategory({ name: 'Clients' })])

  // Act
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'This category was changed somewhere else meanwhile. Cancel, and open it again.',
  )
  expect(name).toHaveValue('Jobs')
  expect(readCategories()[1]).toMatchObject({ name: 'Clients' })
})

// Value: protects=no news about a change that was none; fails_when=a space behind the name is saved, and the news say "Work undefined."; no_claim=spaces inside a name.
test('a space behind the name is no change', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))

  // Act
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' {Enter}')

  // Assert
  await waitFor(() =>
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull(),
  )
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(readCategories()[1]).toMatchObject({ name: 'Work' })
})

// Value: protects=the message names a place that exists; fails_when=it names a subcategory by the category that was just deleted; no_claim=the number of the lines, which the server counts.
test('lines that go into a subcategory are in it under its new place', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([
    defaultCategory,
    buildCategory({ recordCount: 2, completionCount: 2 }),
    buildCategory({ id: 13, name: 'Reading', parentId: 12 }),
  ])
  await askToDelete(user, 'Work')
  await user.click(
    screen.getByRole('combobox', { name: 'Move finished lines to' }),
  )
  await user.click(screen.getByRole('option', { name: 'Work / Reading' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Delete' }))

  // Assert
  expect(
    await screen.findByText(
      'Work is deleted. Its 2 finished lines are in Reading now.',
    ),
  ).toBeVisible()
})

// Value: protects=after a failed "Create" the way out is said and reachable; fails_when=Escape and the cross do nothing and say nothing, because an error stands there already; no_claim=the failure itself.
test.each([
  ['Escape', async (user): Promise<void> => user.keyboard('{Escape}')],
  [
    'the cross',
    async (user): Promise<void> =>
      user.click(screen.getByRole('button', { name: 'Close' })),
  ],
] satisfies [
  string,
  (user: ReturnType<typeof userEvent.setup>) => Promise<void>,
][])(
  'after a failed "Create", %s says what is left to do and leads to Cancel, each time',
  async (_, leave) => {
    // Arrange
    const user = userEvent.setup()
    const { onOpenChange } = await renderDialog()
    await user.click(screen.getByRole('button', { name: 'New category' }))
    await user.type(screen.getByLabelText('Name'), 'Garden')
    act(() => onlineManager.setOnline(false))
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await screen.findByText(
      'You are offline. Nothing was changed. Try again when you are back online.',
    )

    // Act
    await leave(user)

    // Assert
    expect(
      screen.getByText(
        'This category is not created yet. Create or cancel it first.',
      ),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(onOpenChange).not.toHaveBeenCalled()

    // Act: the same once more, from the name
    await user.click(screen.getByLabelText('Name'))
    await leave(user)

    // Assert
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  },
)

test('after a failed "Save", Escape says what is left to do and leads to Cancel', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.type(screen.getByLabelText('Name'), ' and study')
  act(() => onlineManager.setOnline(false))
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await screen.findByText(
    'You are offline. Nothing was changed. Try again when you are back online.',
  )

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(
    screen.getByText('This change is not saved. Save or cancel it first.'),
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel editing' })).toHaveFocus()
})

// Value: protects=the refusal names the category that is there; fails_when=it repeats the typed letters, and nobody finds "work" in the list; no_claim=what counts as the same name.
test('a name that is taken is shown as the other category writes it', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await user.click(screen.getByRole('button', { name: 'New category' }))

  // Act
  await user.type(screen.getByLabelText('Name'), 'work')

  // Assert
  expect(
    screen.getByText(
      'There is a category called Work at the top level already.',
    ),
  ).toBeVisible()
})

// Value: protects=the advice can be followed; fails_when=it says "Create" while that button is off, or the keyboard goes to a button that is off; no_claim=the words beside the name.
test('with a name that is taken, Escape asks for another one and leads to the name', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog([defaultCategory, buildCategory()])
  await openNewForm(user)
  await user.type(screen.getByLabelText('Name'), 'work')

  // Act
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // Assert
  expect(
    screen.getByText(
      'This category cannot be created like this. Change it, or cancel.',
    ),
  ).toBeVisible()
  expect(screen.getByLabelText('Name')).toHaveFocus()
})

// Value: protects=the cross is no dead button on a phone, where the form stands below the edge; fails_when=the sentence appears where nobody sees it; no_claim=the scrolling itself, which the browser does with the focus.
test('with a name that is not created yet, the cross leads to "Create"', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderDialog()
  await openNewForm(user)
  await user.type(screen.getByLabelText('Name'), 'Garden')

  // Act
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // Assert
  expect(screen.getByRole('button', { name: 'Create' })).toHaveFocus()
})

test('after the server has refused a name, Escape leads to Cancel', async () => {
  // Arrange: another tab has added Garden, and this list does not have it yet.
  const user = userEvent.setup()
  await renderDialog()
  await openNewForm(user)
  await user.type(screen.getByLabelText('Name'), 'Garden')
  resetOrpcServer([defaultCategory, buildCategory({ name: 'Garden' })])
  await user.click(screen.getByRole('button', { name: 'Create' }))
  await screen.findByRole('alert')

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
})
