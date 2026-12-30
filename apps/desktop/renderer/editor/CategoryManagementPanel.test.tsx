// @vitest-environment happy-dom
/**
 * @fileoverview The form that creates and edits a category, for the "For notes" mark.
 *
 * Value: protects=one press makes one category with the mark the writer chose; fails_when=a retry
 * creates a second category, an unchanged form sends a command, or the default category cannot be
 * marked; no_claim=that main saves the commands, which categorySync.test.ts covers.
 */
import '@testing-library/jest-dom/vitest'
import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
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
  color: 'blue',
  isDefault: true,
  notesOnly: false,
  parentId: null,
}

/**
 * Mounts the form with a list that grows when a create is accepted, as the workspace snapshot does.
 * @param mode - Create, or the category to edit.
 * @param refusedTypes - Command types to refuse once each.
 * @example const { sent, done } = openForm({ kind: 'create', initialName: '' })
 */
function openForm(
  mode: CategoryPanelMode,
  refusedTypes: WorkspaceCommand['type'][] = [],
) {
  const sent: WorkspaceCommand[] = []
  const done = vi.fn()
  /** Holds the category list the way the workspace snapshot does. */
  function Host() {
    const [categories, setCategories] = useState([GENERAL])
    const accept = async (
      command: WorkspaceCommand,
    ): Promise<CategoryCommandOutcome> => {
      sent.push(command)
      const refusal = refusedTypes.indexOf(command.type)
      if (refusal !== -1) {
        refusedTypes.splice(refusal, 1)
        return { ok: false, reason: 'storage-failed' }
      }
      if (command.type === 'categoryCreate')
        setCategories((current) => [
          ...current,
          {
            id: command.categoryId,
            name: command.name,
            color: command.color,
            isDefault: false,
            notesOnly: false,
            parentId: null,
          },
        ])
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
  return { sent, done, user: userEvent.setup() }
}

test('creating a category for notes marks the category it just made', async () => {
  // Arrange
  vi.spyOn(crypto, 'randomUUID').mockReturnValue(
    '00000000-0000-4000-8000-0000000000d1',
  )
  const { sent, done, user } = openForm({
    kind: 'create',
    initialName: 'Diary',
  })

  // Act
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(sent.map(({ type }) => type)).toEqual([
    'categoryCreate',
    'categorySetNotesOnly',
  ])
  expect(sent[0]).toMatchObject({
    name: 'Diary',
    categoryId: '00000000-0000-4000-8000-0000000000d1',
  })
  expect(sent[1]).toMatchObject({
    categoryId: '00000000-0000-4000-8000-0000000000d1',
    notesOnly: true,
  })
  expect(done).toHaveBeenCalledOnce()
})

test('trying again after the mark failed changes the new category instead of making a second one', async () => {
  // Arrange
  const { sent, done, user } = openForm(
    { kind: 'create', initialName: 'Diary' },
    ['categorySetNotesOnly'],
  )
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Create' }))
  expect(screen.getByRole('alert')).toBeVisible()
  expect(done).not.toHaveBeenCalled()
  sent.length = 0

  // Act
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Journal')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  // Assert
  expect(sent.map(({ type }) => type)).toEqual([
    'categoryRename',
    'categorySetNotesOnly',
  ])
  expect(done).toHaveBeenCalledOnce()
})

test('taking the mark back after it failed is sent too, because the failed one may still arrive', async () => {
  // Arrange — the store keeps a command that failed in storage and may deliver it later.
  const { sent, done, user } = openForm(
    { kind: 'create', initialName: 'Diary' },
    ['categorySetNotesOnly'],
  )
  await user.click(screen.getByRole('checkbox', { name: /^For notes/ }))
  await user.click(screen.getByRole('button', { name: 'Create' }))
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
