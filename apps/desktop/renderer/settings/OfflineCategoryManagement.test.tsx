// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { ElectronSettingsPage } from './ElectronSettingsPage'
import { OfflineCategoryManagement } from './OfflineCategoryManagement'
import {
  GENERAL_CATEGORY,
  renderWithSettings,
  type FakeSettingsOptions,
} from './settingsTestkit'

const WORK = {
  ...GENERAL_CATEGORY,
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Work',
  color: 'green',
  isDefault: false,
} as const

const DEEP_WORK = {
  ...WORK,
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Deep work',
  parentId: WORK.id,
}
const OTHER_ID = '00000000-0000-4000-8000-000000000004'

test('lists categories with children under their parent so the tree is readable offline', async () => {
  // Arrange / Act
  await renderWithSettings(<OfflineCategoryManagement />, {
    categories: [GENERAL_CATEGORY, WORK, DEEP_WORK],
  })

  // Assert
  const items = screen.getAllByRole('listitem').map((item) => item.textContent)
  expect(items.map((text) => text?.replace(/(blue|green)Edit$/, ''))).toEqual([
    'General',
    'Work',
    'Deep work',
  ])
})

test('creates a category through a worker command without any network', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<OfflineCategoryManagement />)

  // Act
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Reading')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.categories.command).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ type: 'categoryCreate', name: 'Reading' }),
    ),
  )
})

// Value: protects=the note that somebody has open in LiveEditor; fails_when=Create opens the new category there, or nobody hears of it and finds no way to it; no_claim=what the workspace does with the command, see WorkspaceService.test.ts.
test('a new category leaves LiveEditor where it is, and "Open it" goes there', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<OfflineCategoryManagement />)
  const { command } = fake.api.categories

  // Act
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Reading')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(await screen.findByText('“Reading” is there.')).toBeVisible()
  const created = command.mock.calls[0]![1] as { categoryId: string }
  expect(created).toMatchObject({
    type: 'categoryCreate',
    isInBackground: true,
  })
  expect(fake.api.liveEditor.show).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Open it' }))

  // Assert
  await waitFor(() => expect(fake.api.liveEditor.show).toHaveBeenCalledOnce())
  expect(command).toHaveBeenLastCalledWith(
    1,
    expect.objectContaining({
      type: 'select',
      categoryId: created.categoryId,
    }),
  )
})

// Value: protects=a name that somebody typed; fails_when=Edit on another category or "New category" throws the changed form away, or nothing says why it stays; no_claim=closing the window, which keeps the form.
test.each(['Edit General', 'New category'])(
  'a changed form stays when somebody presses "%s", and says why',
  async (other) => {
    // Arrange
    const user = userEvent.setup()
    const onChanged = vi.fn()
    await renderWithSettings(
      <OfflineCategoryManagement onChanged={onChanged} />,
      { categories: [GENERAL_CATEGORY, WORK] },
    )
    await user.click(screen.getByRole('button', { name: 'Edit Work' }))
    await user.type(screen.getByLabelText('Name'), ' plans')
    expect(onChanged).toHaveBeenLastCalledWith(true)

    // Act
    await user.click(screen.getByRole('button', { name: other }))

    // Assert
    expect(screen.getByLabelText('Name')).toHaveValue('Work plans')
    expect(screen.getByLabelText('Name')).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent(
      'This form has a change that is not saved. Press Save or Cancel first.',
    )

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: other }))

    // Assert
    expect(onChanged).toHaveBeenLastCalledWith(false)
    expect(screen.queryByDisplayValue('Work plans')).toBeNull()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  },
)

/** Deletes "Work", with "Deep work" inside and the daily lines in it, into General.
 * @example const { command } = await deleteWork(user)
 */
async function deleteWork(
  user: ReturnType<typeof userEvent.setup>,
  options: FakeSettingsOptions = {},
) {
  const rendered = await renderWithSettings(<OfflineCategoryManagement />, {
    categories: [GENERAL_CATEGORY, WORK, DEEP_WORK],
    dailyLines: { categoryId: WORK.id, lines: ['Plan the day'] },
    ...options,
  })
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.selectOptions(
    screen.getByLabelText('Move its writing to, then delete'),
    'General',
  )
  await user.click(screen.getByRole('button', { name: 'Delete category' }))
  return { ...rendered, command: rendered.fake.api.categories.command }
}

const DELETION = {
  type: 'categoryDelete',
  categoryId: '00000000-0000-4000-8000-000000000002',
  destinationId: '00000000-0000-4000-8000-000000000001',
}

// Value: protects=a category with its note, its place and its subcategories from one wrong press; fails_when=the workspace hears of the deletion before Undo is gone, or Undo leaves something behind; no_claim=none beyond protects.
test('Undo brings a deleted category back, and the workspace never hears of it', async () => {
  // Arrange
  const user = userEvent.setup()

  // Act
  const { command, fake } = await deleteWork(user)

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    '“Work” was deleted. Its note and finished lines go to General. Its subcategories go to the top level. Daily lines go to General too.',
  )
  expect(screen.queryByRole('button', { name: 'Edit Work' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit Deep work' })).toBeVisible()

  // Act
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus(),
  )
  await user.keyboard('{Enter}')
  act(() => fake.hideWindow())

  // Assert
  expect(screen.getByRole('button', { name: 'Edit Work' })).toBeVisible()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(command).not.toHaveBeenCalled()
})

// Value: protects=a deletion that somebody wanted; fails_when=it is forgotten when its message goes away, or is sent twice; no_claim=the end of the app, after which the category is still there.
test.each([
  [
    'the window is put away',
    async (_user: unknown, hideWindow: () => void): Promise<void> =>
      act(async () => hideWindow()),
  ],
  [
    'another category is made',
    async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'New category' }))
      await user.type(screen.getByLabelText('Name'), 'Work')
      await user.click(screen.getByRole('button', { name: 'Create' }))
    },
  ],
])('the deletion is final when %s', async (_reason, leave) => {
  // Arrange
  const user = userEvent.setup()
  const { command, fake } = await deleteWork(user)
  expect(command).not.toHaveBeenCalled()

  // Act
  await leave(user, fake.hideWindow)

  // Assert
  await waitFor(() =>
    expect(command).toHaveBeenNthCalledWith(
      1,
      1,
      expect.objectContaining(DELETION),
    ),
  )
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull(),
  )
  act(() => fake.hideWindow())
  expect(
    command.mock.calls.filter(([, sent]) => sent.type === 'categoryDelete'),
  ).toHaveLength(1)
})

// Value: protects=a deletion that somebody wanted; fails_when=another section opens and the category is back later; no_claim=none beyond protects.
test('the deletion is final when another section opens', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<ElectronSettingsPage />, {
    categories: [GENERAL_CATEGORY, WORK],
  })
  await user.click(screen.getByRole('button', { name: 'Categories' }))
  await user.click(screen.getByRole('button', { name: 'Edit Work' }))
  await user.selectOptions(
    screen.getByLabelText('Move its writing to, then delete'),
    'General',
  )
  await user.click(screen.getByRole('button', { name: 'Delete category' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Account' }))

  // Assert
  await waitFor(() =>
    expect(fake.api.categories.command).toHaveBeenCalledExactlyOnceWith(
      1,
      expect.objectContaining(DELETION),
    ),
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Categories' }))

  // Assert
  expect(screen.queryByText(/was deleted/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit Work' })).toBeNull()
})

// Value: protects=the truth about a category; fails_when=a deletion that cannot work looks done, and the reason comes when nobody looks; no_claim=the rules, see category-validator.test.ts.
test('a deletion that cannot work says why in the form, and deletes nothing', async () => {
  // Arrange
  const user = userEvent.setup()

  // Act — its subcategory would meet another one of this name at the top level.
  const { command } = await deleteWork(user, {
    categories: [
      GENERAL_CATEGORY,
      WORK,
      DEEP_WORK,
      { ...WORK, id: OTHER_ID, name: 'Deep work' },
    ],
  })

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There is a category called Deep work at the top level already.',
  )
  expect(screen.getByRole('button', { name: 'Edit Work' })).toBeVisible()
  expect(command).not.toHaveBeenCalled()
})

// Value: protects=the truth about a category; fails_when=the workspace refuses the deletion later and the category comes back without a word; no_claim=why it refuses.
test('a category that could not be deleted is back in the list with the reason', async () => {
  // Arrange
  const user = userEvent.setup()
  const { command, fake } = await deleteWork(user)
  command.mockResolvedValueOnce({
    ok: false,
    reason: 'storage-failed',
  } as never)

  // Act
  await act(async () => fake.hideWindow())

  // Assert
  expect(await screen.findByText(/^“Work” was not deleted\./)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Edit Work' })).toBeVisible()
})

test('keeps the form open and shows the duplicate-name copy inline when main refuses', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<OfflineCategoryManagement />, {
    categories: [GENERAL_CATEGORY],
  })
  fake.api.categories.command.mockResolvedValueOnce({
    ok: false,
    reason: 'name-taken-local',
  } as never)

  // Act
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Work')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'There is a category called Work at the top level already.',
  )
  expect(screen.getByLabelText('Name')).toHaveValue('Work')
})

test('hides rename, move and delete for the default category and explains why', async () => {
  // Arrange
  const user = userEvent.setup()
  await renderWithSettings(<OfflineCategoryManagement />)

  // Act
  await user.click(screen.getByRole('button', { name: 'Edit General' }))

  // Assert
  const form = screen.getByRole('form', { name: 'Edit category' })
  expect(
    within(form).getByText(
      'General is your default category. Its name and place stay as they are.',
    ),
  ).toBeVisible()
  expect(within(form).queryByLabelText('Name')).not.toBeInTheDocument()
})

test('explains that categories wait for LiveEditor while the workspace is still opening', async () => {
  // Arrange / Act
  await renderWithSettings(<OfflineCategoryManagement />, { phase: 'opening' })

  // Assert
  expect(
    screen.getByText('Categories are available once LiveEditor has opened.'),
  ).toBeVisible()
})

// Value: protects=an answer to every press; fails_when=a command that main refuses with an error leaves the form without a word; no_claim=which commands main refuses.
test.each([
  "Error invoking remote method 'settings-window-category-command': Error: IPC validation failed on 'settings-window-category-command': name: Too long",
  'The window was closed',
])(
  'the form stays open and says that nothing changed after "%s"',
  async (error) => {
    // Arrange
    const user = userEvent.setup()
    const { fake } = await renderWithSettings(<OfflineCategoryManagement />)
    fake.api.categories.command.mockRejectedValueOnce(new Error(error))
    await user.click(screen.getByRole('button', { name: 'New category' }))
    await user.type(screen.getByLabelText('Name'), 'Reading')

    // Act
    await user.click(screen.getByRole('button', { name: 'Create' }))

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That change could not be applied. Please try again.',
    )
    expect(screen.getByLabelText('Name')).toHaveValue('Reading')
    expect(screen.getByRole('button', { name: 'Create' })).toBeEnabled()
  },
)

test('a corrected name is sent as a new command after main refused the first one by its form', async () => {
  // Arrange
  const user = userEvent.setup()
  const { fake } = await renderWithSettings(<OfflineCategoryManagement />)
  const { command } = fake.api.categories
  command.mockRejectedValueOnce(new Error('IPC validation failed on x: name'))
  await user.click(screen.getByRole('button', { name: 'New category' }))
  await user.type(screen.getByLabelText('Name'), 'Reading')
  await user.click(screen.getByRole('button', { name: 'Create' }))
  await screen.findByRole('alert')

  // Act
  await user.type(screen.getByLabelText('Name'), ' list')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert — only an unanswered command is sent a second time.
  expect(command.mock.calls.map(([, sent]) => sent)).toMatchObject([
    { type: 'categoryCreate', name: 'Reading' },
    { type: 'categoryCreate', name: 'Reading list' },
  ])
})
