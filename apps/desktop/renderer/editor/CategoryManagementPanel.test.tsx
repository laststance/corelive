// @vitest-environment happy-dom
/**
 * @fileoverview The form that creates and edits a category, for the "For notes" mark.
 *
 * Value: protects=one press makes one category with the mark the writer chose; fails_when=a retry
 * creates a second category, an unchanged form sends a command, or the default category cannot be
 * marked; no_claim=that main saves the commands, which categorySync.test.ts covers.
 */
import '@testing-library/jest-dom/vitest'
import type { CategoryColor } from '@corelive/desktop-contract/category'
import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import type { CategoryCommandOutcome } from './categoryCopy'
import {
  CategoryManagementPanel,
  type CategoryPanelMode,
} from './CategoryManagementPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const GENERAL = {
  id: '00000000-0000-4000-8000-0000000000a1',
  name: 'General',
  color: 'blue' as const,
  isDefault: true,
  notesOnly: false,
  parentId: null,
}

const WORK = {
  ...GENERAL,
  id: '00000000-0000-4000-8000-0000000000a2',
  name: 'Work',
  isDefault: false,
}
const READING = {
  ...WORK,
  id: '00000000-0000-4000-8000-0000000000a3',
  name: 'Reading',
}
const LIST = [
  GENERAL,
  WORK,
  READING,
  {
    ...WORK,
    id: '00000000-0000-4000-8000-0000000000a4',
    name: 'Books',
    parentId: GENERAL.id,
  },
  {
    ...WORK,
    id: '00000000-0000-4000-8000-0000000000a5',
    name: 'Books',
    parentId: READING.id,
  },
]

/**
 * Mounts the form with a list that grows when a create is accepted, as the workspace snapshot does.
 * @param mode - Create, or the category to edit.
 * @param trouble.refusals - Reasons by command type, each used once; nothing is saved.
 * @param trouble.lostAnswers - How many commands are saved without an answer.
 * @param trouble.isListStale - Whether a created category stays out of the list.
 * @example const { sent, done } = openForm({ kind: 'create', initialName: '' })
 */
function openForm(
  mode: CategoryPanelMode,
  {
    refusals = {},
    lostAnswers = 0,
    isListStale = false,
  }: {
    refusals?: Partial<Record<WorkspaceCommand['type'], string>>
    lostAnswers?: number
    isListStale?: boolean
  } = {},
) {
  const sent: WorkspaceCommand[] = []
  const done = vi.fn()
  type Listed = Omit<typeof GENERAL, 'parentId' | 'color'> & {
    parentId: string | null
    color: CategoryColor
  }
  let update: Dispatch<SetStateAction<Listed[]>>
  /** Holds the category list the way the workspace snapshot does. */
  function Host() {
    const [categories, setCategories] = useState<Listed[]>(LIST)
    update = setCategories
    const accept = async (
      command: WorkspaceCommand,
    ): Promise<CategoryCommandOutcome> => {
      const isRepeated = sent.some(
        ({ commandId }) => commandId === command.commandId,
      )
      sent.push(command)
      const reason = refusals[command.type]
      if (reason) {
        delete refusals[command.type]
        return { ok: false, reason }
      }
      if (command.type === 'categoryCreate' && !isRepeated && !isListStale)
        setCategories((current) => [
          ...current,
          {
            id: command.categoryId,
            name: command.name,
            color: command.color,
            isDefault: false,
            notesOnly: command.notesOnly ?? false,
            parentId: null,
          },
        ])
      if (lostAnswers-- > 0) return { ok: false, reason: 'storage-failed' }
      return { ok: true }
    }
    return (
      <CategoryManagementPanel
        mode={mode}
        categories={categories}
        onCommand={accept}
        onDone={done}
      />
    )
  }
  render(<Host />)
  return {
    sent,
    done,
    refusals,
    user: userEvent.setup(),
    remove: (id: string): void =>
      update((current) => current.filter((category) => category.id !== id)),
    /** Changes a category from outside, as an agent or another window does. */
    change: (id: string, fields: Partial<Listed>): void =>
      update((current) =>
        current.map((category) =>
          category.id === id ? { ...category, ...fields } : category,
        ),
      ),
  }
}

test('creating a category for notes is one command, so it cannot stop halfway', async () => {
  // Arrange
  const { sent, done, user } = openForm({
    kind: 'create',
    initialName: 'Diary',
  })

  // Act
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryCreate', name: 'Diary', notesOnly: true },
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('pressing Create again after a lost answer sends the same command, then only what changed since', async () => {
  // Arrange
  const { sent, done, user } = openForm(
    { kind: 'create', initialName: 'Diary' },
    { lostAnswers: 1 },
  )
  await user.click(screen.getByRole('button', { name: 'Create' }))
  expect(screen.getByRole('alert')).toBeVisible()
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Journal')

  // Act
  await user.click(screen.getByRole('button', { name: /^(Create|Save)$/ }))

  // Assert — the workspace knows the second one by its id and makes no second category.
  expect(sent.map(({ type }) => type)).toEqual([
    'categoryCreate',
    'categoryCreate',
    'categoryRename',
  ])
  expect(sent[1]).toEqual(sent[0])
  const { categoryId } = sent[0] as { categoryId: string }
  expect(sent[2]).toMatchObject({ name: 'Journal', categoryId })
  expect(done).toHaveBeenCalledOnce()
})

test('after a refused name, Create sends a new command', async () => {
  // Arrange
  const { sent, done, user } = openForm(
    // Another window has just made this one, and the list here does not show it yet.
    { kind: 'create', initialName: 'Garden' },
    { refusals: { categoryCreate: 'name-taken-local' } },
  )
  await user.click(screen.getByRole('button', { name: 'Create' }))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There is a category called Garden at the top level already.',
  )
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' 2')
  // It was about the name before.
  expect(screen.queryByRole('alert')).toBeNull()

  // Act
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryCreate', name: 'Garden' },
    { type: 'categoryCreate', name: 'Garden 2' },
  ])
  expect(sent[1]!.commandId).not.toBe(sent[0]!.commandId)
  expect(done).toHaveBeenCalledOnce()
})

// Value: protects=telling categories apart; fails_when=“general” stands beside “General”, or the form refuses a name that is free in its place; no_claim=names from a sync or an agent, where capitals count.
test('a name that is taken is refused whatever its capitals, and names the category that has it', async () => {
  // Arrange
  const { sent, user } = openForm({ kind: 'create', initialName: ' general ' })

  // Act
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There is a category called General at the top level already.',
  )
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  expect(sent).toEqual([])

  // Act: inside another category the name is free
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Inside' }),
    'Work',
  )
  expect(screen.queryByRole('alert')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryCreate', name: ' general ', parentId: WORK.id },
  ])
})

test('a category cannot move to a place where its name is taken', async () => {
  // Arrange: “Books” is in General and in Reading
  const { sent, user } = openForm({ kind: 'edit', categoryId: LIST[3]!.id })

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Inside' }),
    'Reading',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There is a category called Books in there already.',
  )
  expect(sent).toEqual([])
})

// Value: protects=a move or a new name while an agent changes the same category; fails_when=the form judges the old name or the old place, which Save would not send; no_claim=none beyond protects.
test('a category that got another name since can move to where its old name is taken', async () => {
  // Arrange: “Books” is in Reading too
  const { sent, done, change, user } = openForm({
    kind: 'edit',
    categoryId: LIST[3]!.id,
  })
  act(() => change(LIST[3]!.id, { name: 'Trips' }))

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Inside' }),
    'Reading',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryReparent', parentId: READING.id },
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('a new name is refused in the place to which the category was moved since', async () => {
  // Arrange: an agent moves “Work” into Reading, which has “Books”
  const { sent, change, user } = openForm({
    kind: 'edit',
    categoryId: WORK.id,
  })
  act(() => change(WORK.id, { parentId: READING.id }))
  const field = screen.getByRole('textbox', { name: 'Name' })

  // Act
  await user.clear(field)
  await user.type(field, 'books')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    'There is a category called Books in there already.',
  )
  expect(sent).toEqual([])
})

test('somebody can change only the capitals of a category', async () => {
  // Arrange
  const { sent, done, user } = openForm({ kind: 'edit', categoryId: WORK.id })
  const field = screen.getByRole('textbox', { name: 'Name' })

  // Act
  await user.clear(field)
  await user.type(field, 'work')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryRename', name: 'work' }])
  expect(done).toHaveBeenCalledOnce()
})

// Value: protects=a category whose name differs from another one only in its capitals, for example from another Mac; fails_when=its color or its mark cannot be saved any more; no_claim=how the two came to be.
test('of two categories that differ only in capitals, each still takes a new color and the mark for notes', async () => {
  // Arrange
  const { sent, done, change, user } = openForm({
    kind: 'edit',
    categoryId: WORK.id,
  })
  act(() => change(READING.id, { name: 'WORK' }))

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Color' }),
    'Green',
  )
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryRecolor', color: 'green' },
    { type: 'categorySetNotesOnly', notesOnly: true },
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('Save leaves alone what an agent changed while the form was open', async () => {
  // Arrange
  const { sent, user, change } = openForm({
    kind: 'edit',
    categoryId: WORK.id,
  })
  act(() => change(WORK.id, { name: 'Projects', notesOnly: true }))

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Color' }),
    'green',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryRecolor', color: 'green' }])
})

test('the list to move the writing to tells two categories of one name apart', () => {
  // Arrange / Act
  openForm({ kind: 'edit', categoryId: WORK.id })

  // Assert
  expect(
    within(
      screen.getByRole('combobox', {
        name: 'Move its writing to, then delete',
      }),
    )
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual([
    'Choose a category',
    'General',
    'General / Books',
    'Reading',
    'Reading / Books',
  ])
})

test('a name that is too long says so while it is typed, and is not sent', async () => {
  // Arrange
  const { sent, user } = openForm({ kind: 'create', initialName: '' })
  const field = screen.getByRole('textbox', { name: 'Name' })
  await user.click(field)

  // Act
  await user.paste('n'.repeat(31))

  // Assert
  expect(screen.getByRole('alert')).toHaveTextContent(
    '31 characters. A name has at most 30.',
  )
  expect(field).toHaveAccessibleDescription(
    '31 characters. A name has at most 30.',
  )
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()

  // Act
  await user.keyboard('{Backspace}')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([{ name: 'n'.repeat(30) }])
})

test('a name takes at most 255 characters, which is what main accepts', async () => {
  // Arrange
  const { user } = openForm({ kind: 'create', initialName: '' })
  const field = screen.getByRole('textbox', { name: 'Name' })
  await user.click(field)

  // Act
  await user.paste('n'.repeat(300))

  // Assert
  expect(field).toHaveValue('n'.repeat(255))
})

test('taking the mark back after it failed is sent too, because the failed one may still arrive', async () => {
  // Arrange — the store keeps a command that failed in storage and may deliver it later.
  const { sent, done, user } = openForm(
    { kind: 'edit', categoryId: WORK.id },
    { refusals: { categorySetNotesOnly: 'storage-failed' } },
  )
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  sent.length = 0

  // Act
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categorySetNotesOnly', notesOnly: false },
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('the default category can be for notes', async () => {
  // Arrange
  const { sent, user } = openForm({ kind: 'edit', categoryId: GENERAL.id })

  // Act
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([
    {
      type: 'categorySetNotesOnly',
      categoryId: '00000000-0000-4000-8000-0000000000a1',
      notesOnly: true,
    },
  ])
})

test('saving without a change sends nothing', async () => {
  // Arrange
  const { sent, done, user } = openForm({
    kind: 'edit',
    categoryId: GENERAL.id,
  })

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toEqual([])
  expect(done).toHaveBeenCalledOnce()
})

test('after a definite refusal, Save leaves a field alone that shows its old value again', async () => {
  // Arrange — the refused name can never arrive later, and an agent renames the category meanwhile.
  const { sent, user, change } = openForm(
    { kind: 'edit', categoryId: WORK.id },
    { refusals: { categoryRename: 'name-taken-local' } },
  )
  const field = screen.getByRole('textbox', { name: 'Name' })
  await user.clear(field)
  await user.type(field, 'Reading')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await user.clear(field)
  await user.type(field, 'Work')
  act(() => change(WORK.id, { name: 'Projects' }))
  sent.length = 0

  // Act
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Color' }),
    'green',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryRecolor', color: 'green' }])
})

test('the old name is sent when an answer was lost, also after another name was refused', async () => {
  // Arrange — "Books" may be saved, "Reading" is refused, and the writer goes back to "Work".
  const { sent, user, refusals } = openForm(
    { kind: 'edit', categoryId: WORK.id },
    { refusals: { categoryRename: 'worker-unavailable' } },
  )
  const field = screen.getByRole('textbox', { name: 'Name' })
  await user.clear(field)
  await user.type(field, 'Books')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  refusals.categoryRename = 'name-taken-local'
  await user.clear(field)
  await user.type(field, 'Reading')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await user.clear(field)
  await user.type(field, 'Work')
  sent.length = 0

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryRename', name: 'Work' }])
})

test('a first try that was never made does not stop the corrected one', async () => {
  // Arrange — the answer was lost, and on the second try the workspace refuses the old name.
  const { sent, done, user, refusals } = openForm(
    { kind: 'create', initialName: 'Garden' },
    { refusals: { categoryCreate: 'worker-unavailable' } },
  )
  await user.click(screen.getByRole('button', { name: 'Create' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' 2')
  refusals.categoryCreate = 'name-taken-local'

  // Act
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([
    { type: 'categoryCreate', name: 'Garden' },
    { type: 'categoryCreate', name: 'Garden' },
    { type: 'categoryCreate', name: 'Garden 2' },
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('a category that is deleted while its form is open is named as gone', async () => {
  // Arrange
  const { done, user, remove } = openForm({
    kind: 'edit',
    categoryId: WORK.id,
  })

  // Act
  act(() => remove(WORK.id))

  // Assert
  expect(screen.getByRole('status')).toHaveTextContent(
    'This category is not on this Mac any more.',
  )
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(done).toHaveBeenCalledOnce()
})

test('a chosen place that is deleted meanwhile is not sent', async () => {
  // Arrange
  const { sent, user, remove } = openForm({
    kind: 'create',
    initialName: 'Diary',
  })
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Inside' }),
    'Reading',
  )
  act(() => remove(READING.id))

  // Act
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryCreate', parentId: null }])
})

test('"Delete category" goes off when the category to move the writing to is deleted', async () => {
  // Arrange
  const { user, remove } = openForm({ kind: 'edit', categoryId: WORK.id })
  const list = screen.getByRole('combobox', {
    name: 'Move its writing to, then delete',
  })
  await user.selectOptions(list, 'Reading')
  expect(screen.getByRole('button', { name: 'Delete category' })).toBeEnabled()

  // Act
  act(() => remove(READING.id))

  // Assert
  expect(list).toHaveDisplayValue('Choose a category')
  expect(screen.getByRole('button', { name: 'Delete category' })).toBeDisabled()
})

test('a long text from the search field fits into the name', async () => {
  // Arrange
  const { sent, user } = openForm({
    kind: 'create',
    initialName: 'n'.repeat(300),
  })

  // Assert
  const field = screen.getByRole('textbox', { name: 'Name' })
  expect(field).toHaveValue('n'.repeat(255))
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()

  // Act
  await user.clear(field)
  await user.type(field, 'Short')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent).toMatchObject([{ name: 'Short' }])
})

// Value: protects=where another window put a category; fails_when=its first place was deleted and the form writes "Top level" over the new one; no_claim=none beyond protects.
test('a place that was deleted after the first try is not sent as a change', async () => {
  // Arrange — made inside "Work" without an answer; then "Work" is deleted.
  const { sent, done, user, remove } = openForm(
    { kind: 'create', initialName: 'Diary' },
    { lostAnswers: 1 },
  )
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Inside' }),
    'Work',
  )
  await user.click(screen.getByRole('button', { name: 'Create' }))
  act(() => remove(WORK.id))

  // Act
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent.map(({ type }) => type)).toEqual([
    'categoryCreate',
    'categoryCreate',
  ])
  expect(done).toHaveBeenCalledOnce()
})

// Value: protects=correcting a name after the category was made; fails_when=the list does not show it yet and "Save" does nothing; no_claim=why the list could not be read.
test('a category that was made can be corrected before the list shows it', async () => {
  // Arrange — the second try finds it made, and its new name is refused.
  const { sent, done, user } = openForm(
    { kind: 'create', initialName: 'Diary' },
    {
      lostAnswers: 1,
      isListStale: true,
      refusals: { categoryRename: 'invalid-name' },
    },
  )
  const field = screen.getByRole('textbox', { name: 'Name' })
  await user.click(screen.getByRole('button', { name: 'Create' }))
  await user.type(field, ' of a very long year')
  await user.click(screen.getByRole('button', { name: 'Create' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  await user.clear(field)
  await user.type(field, 'Year')
  sent.length = 0

  // Act
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryRename', name: 'Year' }])
  expect(done).toHaveBeenCalledOnce()
})

// Value: protects=letters typed after Return while the answer is on its way; fails_when=the form closes over them, so that nobody sees them again; no_claim=LiveEditor, whose note of a new category is open before the next letter.
test('letters typed into the name while it is being saved keep the form open', async () => {
  // Arrange: main needs its time
  const sent: WorkspaceCommand[] = []
  let answer = (): void => undefined
  const done = vi.fn()
  render(
    <CategoryManagementPanel
      mode={{ kind: 'create', initialName: '' }}
      categories={LIST}
      onCommand={async (command) => {
        sent.push(command)
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return { ok: true }
      }}
      onDone={done}
    />,
  )
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('Name'), 'Ideas{Enter}')

  // Act
  await user.keyboard(' Pay')
  await act(async () => answer())

  // Assert
  expect(sent).toMatchObject([{ type: 'categoryCreate', name: 'Ideas' }])
  expect(done).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Name')).toHaveValue('Ideas Pay')
  expect(screen.getByRole('button', { name: 'Save' })).toBeVisible()
})
