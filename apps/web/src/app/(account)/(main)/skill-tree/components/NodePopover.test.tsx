import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { NodePopover } from './NodePopover'

test('only a saved task whose source still exists can be taken off its skill', () => {
  // Arrange
  const onUnassign = vi.fn()
  render(
    <NodePopover
      open
      onOpenChange={vi.fn()}
      name="APIs"
      assignedTasks={[
        { id: 'todo-10', removableTodoId: 10, text: 'Fix auth bug' },
        { id: 'assignment-2', removableTodoId: null, text: 'Write tests' },
      ]}
      onUnassign={onUnassign}
      onRename={vi.fn()}
      onRemove={vi.fn()}
    >
      <button>APIs</button>
    </NodePopover>,
  )
  const list = screen.getByRole('list', { name: 'Finished lines in APIs' })
  expect(within(list).getByText('Fix auth bug')).toBeVisible()
  expect(within(list).getByText('Write tests')).toBeVisible()

  // Act
  fireEvent.click(within(list).getByRole('button'))

  // Assert
  expect(within(list).getAllByRole('button')).toHaveLength(1)
  expect(onUnassign).toHaveBeenCalledExactlyOnceWith(10)
})

test('sixty tasks with deleted sources are all listed and counted, without remove buttons', () => {
  // Arrange / Act
  render(
    <NodePopover
      open
      onOpenChange={vi.fn()}
      name="Git"
      assignedTasks={Array.from({ length: 60 }, (_, index) => ({
        id: `assignment-${index}`,
        removableTodoId: null,
        text: `Old task ${index}`,
      }))}
      onUnassign={vi.fn()}
      onRename={vi.fn()}
      onRemove={vi.fn()}
    >
      <button>Git</button>
    </NodePopover>,
  )

  // Assert
  const dialog = screen.getByRole('dialog', { name: 'Git' })
  expect(within(dialog).getByText('60 finished lines')).toBeVisible()
  expect(within(dialog).getAllByRole('listitem')).toHaveLength(60)
  // No button per task, and a skill with tasks cannot be removed.
  expect(
    within(dialog)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual(['Rename'])
})

test('a skill without tasks says so instead of showing an empty list', () => {
  // Arrange / Act
  render(
    <NodePopover
      open
      onOpenChange={vi.fn()}
      name="Rust"
      assignedTasks={[]}
      onUnassign={vi.fn()}
      onRename={vi.fn()}
      onRemove={vi.fn()}
    >
      <button>Rust</button>
    </NodePopover>,
  )

  // Assert
  expect(screen.getByText('No finished line yet')).toBeVisible()
  expect(screen.queryByRole('list')).toBeNull()
})
