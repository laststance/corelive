// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import type { DurableEditorStore } from './editor/DurableEditorStore'
import { NativeDetails } from './NativeDetails'

afterEach(cleanup)

const WORK = '00000000-0000-4000-8000-0000000000a1'
const HOME = '00000000-0000-4000-8000-0000000000a2'
const DONE = '00000000-0000-4000-8000-0000000000d1'

/** Opens Details with one finished line in Work, and records where somebody moves it. */
function openDetails() {
  const onMove = vi.fn(async (_line: unknown, _categoryId: string) => undefined)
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
        {
          ...category,
          id: '00000000-0000-4000-8000-0000000000a4',
          name: 'Recipes',
          notesOnly: true,
        },
      ],
      categoryMoves: {},
      binding: null,
    },
  } as unknown as Extract<OfflineEditorSnapshot, { phase: 'ready' }>
  const store = {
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
      lineActions={{
        onUndo: async () => null,
        onFinishAgain: async () => true,
        onMove,
        onOpenNote: async () => undefined,
      }}
      onSelect={vi.fn(async () => undefined)}
      onFeedback={vi.fn()}
      error={null}
      feedback={null}
      onDismiss={vi.fn()}
      onWrite={vi.fn()}
    />,
  )
  return { onMove, user: userEvent.setup() }
}

// Value: protects=correcting the category from Details, by keyboard; fails_when=the menu starts on another category than that of the line, so that Return moves it, or offers a deleted one or one for notes; no_claim=saving, which WorkspaceArchive covers.
test('Change category opens on the category of the line, and moves it only to another one', async () => {
  // Arrange
  const { onMove, user } = openDetails()
  const button = async (): Promise<HTMLElement> =>
    screen.findByRole('button', { name: 'Change category' })
  ;(await button()).focus()

  // Act
  await user.keyboard('{Enter}')

  // Assert
  expect(
    (await screen.findAllByRole('option')).map((option) =>
      option.getAttribute('aria-label'),
    ),
  ).toEqual(['Work', 'Home'])
  expect(screen.getByRole('option', { name: 'Work' })).toHaveAttribute(
    'aria-description',
    'Current category',
  )

  // Act: Return on what the menu starts with
  await user.keyboard('{Enter}')

  // Assert
  await waitFor(() => expect(screen.queryByRole('option')).toBeNull())
  expect(onMove).not.toHaveBeenCalled()
  const sameButton = await button()
  await waitFor(() => expect(sameButton).toHaveFocus())

  // Act
  await user.keyboard('{Enter}')
  await screen.findByRole('option', { name: 'Home' })
  await user.keyboard('{ArrowDown}{Enter}')

  // Assert
  expect(onMove).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: '00000000-0000-4000-8000-0000000000d1' }),
    '00000000-0000-4000-8000-0000000000a2',
  )
})
