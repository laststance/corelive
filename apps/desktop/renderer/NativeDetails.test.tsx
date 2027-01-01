// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type {
  OfflineEditorSnapshot,
  WorkspaceCommand,
} from '@corelive/desktop-contract/offline-workspace-v2'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import type { DurableEditorStore } from './editor/DurableEditorStore'
import { NativeDetails } from './NativeDetails'

afterEach(cleanup)

const WORK = '00000000-0000-4000-8000-0000000000a1'
const HOME = '00000000-0000-4000-8000-0000000000a2'
const DONE = '00000000-0000-4000-8000-0000000000d1'

/** Opens Details with one finished task in Work, and records the commands it sends. */
function openDetails() {
  const command = vi.fn(async (_command: WorkspaceCommand) => true)
  const completion = {
    id: DONE,
    categoryId: WORK,
    title: 'Wash the dishes',
    completedAt: Date.UTC(2026, 11, 30, 9),
    timezone: 'Asia/Tokyo',
  }
  const category = { removed: false, historical: false, color: 'blue' }
  const main = {
    phase: 'ready',
    generation: 1,
    sync: { state: 'local-only' },
    workspace: {
      revision: 1,
      categories: [
        { ...category, id: WORK, name: 'Work' },
        { ...category, id: HOME, name: 'Home' },
        {
          ...category,
          id: '00000000-0000-4000-8000-0000000000a3',
          name: 'Deleted',
          removed: true,
        },
      ],
      categoryMoves: {},
      binding: null,
    },
  } as unknown as Extract<OfflineEditorSnapshot, { phase: 'ready' }>
  const store = {
    command,
    getSnapshot: () => ({ error: null }),
    subscribe: () => () => undefined,
    host: {
      details: async () => ({ total: 0, records: [] }),
      undoHistory: async () => ({ total: 1, completions: [completion] }),
      recoveryCopies: async () => ({ total: 0, copies: [] }),
    },
  } as unknown as DurableEditorStore
  render(
    <NativeDetails
      store={store}
      main={main}
      busy={false}
      onClose={vi.fn()}
      onUndo={vi.fn(async () => undefined)}
      onSelect={vi.fn(async () => undefined)}
      onFeedback={vi.fn()}
      error={null}
      feedback={null}
      onDismiss={vi.fn()}
      onWrite={vi.fn()}
    />,
  )
  return { command, user: userEvent.setup() }
}

// Value: protects=correcting the category from Details, by keyboard; fails_when=its own or a deleted category is offered, or another task moves; no_claim=saving, which WorkspaceArchive covers.
test('Change category moves the finished task to the category that was chosen', async () => {
  // Arrange
  const { command, user } = openDetails()
  const button = await screen.findByRole('button', { name: 'Change category' })
  button.focus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  const list = await screen.findByRole('combobox', {
    name: 'Destination category',
  })
  expect([...list.querySelectorAll('option')].map(({ text }) => text)).toEqual([
    'Home',
  ])

  // Act
  await user.click(screen.getByRole('button', { name: 'Move' }))

  // Assert
  expect(command).toHaveBeenCalledExactlyOnceWith({
    type: 'moveCompletion',
    commandId: expect.any(String),
    completionId: '00000000-0000-4000-8000-0000000000d1',
    categoryId: '00000000-0000-4000-8000-0000000000a2',
  })
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  )
})
