import { DragDropProvider } from '@dnd-kit/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { SkillNodeCircle } from './SkillNodeCircle'

test('a skill shows its name as text and announces how many tasks it holds', () => {
  // Arrange
  const onOpenChange = vi.fn()
  render(
    <DragDropProvider>
      <SkillNodeCircle
        node={{ id: 1, name: 'APIs', x: 0.5, y: 0.5, taskCount: 40 }}
        isOpen={false}
        onOpenChange={onOpenChange}
        assignedTasks={[]}
        onUnassign={vi.fn()}
        onRename={vi.fn()}
        onRemove={vi.fn()}
      />
    </DragDropProvider>,
  )

  // Act
  fireEvent.click(
    screen.getByRole('button', { name: 'APIs, 40 tasks assigned' }),
  )

  // Assert
  expect(screen.getByText('APIs')).toBeVisible()
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true)
})
