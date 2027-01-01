/**
 * @vitest-environment happy-dom
 * @fileoverview The rows of lines that were opened in Details or Your year. What is shown of them has its tests in
 * `NativeEditor.first-line.test.tsx` and `YourYear.test.tsx`.
 */
import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'

import type { ListedLine } from './FinishedLineRow'
import { useOpenedRows, type ViewLineActions } from './openedRows'

const line = (id: string, completedAt: number): ListedLine => ({
  id,
  title: id,
  completedAt,
  categoryId: 'general',
})
const lineActions: ViewLineActions = {
  onUndo: async () => ({ noteId: 'general', isNewLine: false }),
  onFinishAgain: async () => true,
  onMove: async () => undefined,
  onOpenNote: async () => undefined,
}

// Value: protects=the category of a line that an agent moves later; fails_when=the row of a line that was finished again stays
// at the end of the page with what it said before, although its record comes with "Show more"; no_claim=how long a page is.
test('a line that was finished again leaves the list when it belongs behind "Show more"', async () => {
  // Arrange
  const invoice = line('invoice', 8)
  const { result, rerender } = renderHook(
    ({ listed, hasMore }: { listed: ListedLine[]; hasMore: boolean }) =>
      useOpenedRows(lineActions, listed, hasMore),
    { initialProps: { listed: [line('lunch', 12), invoice], hasMore: false } },
  )
  const titles = (listed: ListedLine[]): (string | null)[] =>
    result.current.rowsOf(listed, () => true).map((row) => row.line.title)
  await act(async () => result.current.actions.onUndo(invoice))
  const without = [line('tea', 15), line('lunch', 12)]
  rerender({ listed: without, hasMore: false })
  expect(titles(without)).toEqual(['tea', 'lunch', 'invoice'])

  // Act
  await act(async () =>
    result.current.actions.onFinishAgain(invoice, 'general'),
  )

  // Assert: main has not answered yet, so the row stays.
  expect(titles(without)).toEqual(['tea', 'lunch', 'invoice'])

  // Act
  rerender({ listed: without, hasMore: true })

  // Assert
  expect(titles(without)).toEqual(['tea', 'lunch'])
})
