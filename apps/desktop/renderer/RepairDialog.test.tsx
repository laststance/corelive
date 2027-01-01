// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { RepairDialog } from './RepairDialog'

afterEach(cleanup)

test('"Compare versions" says that this Mac has taken the line back, so nobody keeps that by mistake (#364)', () => {
  // Arrange: this Mac has undone the line, and another one has moved it meanwhile.
  const category = { removed: false, historical: false, color: 'blue' }
  const main = {
    workspace: {
      categories: [
        { ...category, id: 'work', name: 'Work', parentId: null },
        { ...category, id: 'home', name: 'Home', parentId: null },
      ],
      categoryMoves: {},
    },
  }
  const line = {
    title: 'Wash the dishes',
    completedAt: Date.UTC(2026, 11, 30, 9),
  }

  // Act
  render(
    <RepairDialog
      repair={{
        kind: 'conflict',
        completion: {
          ...line,
          id: 'line',
          categoryId: 'work',
          cancelled: true,
          remote: { ...line, categoryId: 'home', cancelled: false },
        } as never,
      }}
      main={main as never}
      store={{ command: vi.fn() } as never}
      onClose={vi.fn()}
      restoreFocus={vi.fn()}
      onFeedback={vi.fn()}
    />,
  )

  // Assert
  const partOf = (heading: string): HTMLElement =>
    screen.getByRole('heading', { name: heading }).parentElement!
  expect(
    within(partOf('On this Mac')).getByText(/^Work · .* · Open again$/),
  ).toBeVisible()
  expect(
    within(partOf('On CoreLive Dashboard')).getByText(/^Home · .*\d$/),
  ).toBeVisible()
})
