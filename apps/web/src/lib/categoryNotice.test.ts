import { QueryClient } from '@tanstack/react-query'
import { expect, test } from 'vitest'

import type { DeletedCategory } from '@/server/schemas/category'

import {
  finishCategoryUndo,
  readCategoryNews,
  setCategoryNotice,
} from './categoryNotice'

/** A deletion as the server answers with it. */
function deletion(
  name: string,
  lines: DeletedCategory['lines'],
): DeletedCategory {
  return {
    receiptId: name.length,
    id: name.length,
    name,
    color: 'blue',
    parentId: null,
    createdAt: new Date('2026-09-07T00:00:00.000Z'),
    destinationId: 1,
    childIds: [],
    skillIds: [],
    todoIds: [],
    lines,
    lineCount: lines.length,
  }
}

/** Deletes a category in the news, like `CategoryDeletion` does. */
function addDeletion(
  queryClient: QueryClient,
  name: string,
  lines: DeletedCategory['lines'],
): void {
  setCategoryNotice(queryClient, {
    text: `${name} is deleted.`,
    undo: { kind: 'delete', shownAt: null, deleted: deletion(name, lines) },
  })
}

/** Takes the newest deletion back; the server answers with these new revisions. */
function undoNewest(
  queryClient: QueryClient,
  lines: DeletedCategory['lines'],
): void {
  const step = readCategoryNews(queryClient).steps.at(-1)!
  finishCategoryUndo(queryClient, step, 'It is back.', {
    name: 'It',
    lineCount: lines.length,
    lines,
  })
}

/** Reads which lines the Undo that comes next asks for. */
function readNextLines(queryClient: QueryClient): DeletedCategory['lines'] {
  const undo = readCategoryNews(queryClient).steps.at(-1)?.undo
  return undo?.kind === 'delete' ? undo.deleted.lines : []
}

// Value: protects=lines that several deletions have moved come all the way back; fails_when=an earlier deletion waits for a revision that a later one has changed, and its category comes back empty; no_claim=the numbers that the server gives, which categoryRestore.test.ts has.
test('a line that three deletions have moved comes back through all three', () => {
  // Arrange: line 7 went from Work to Home to Study to General. Each step gave it the next revision.
  const queryClient = new QueryClient()
  addDeletion(queryClient, 'Work', [[7, 2]])
  addDeletion(queryClient, 'Home', [[7, 3]])
  addDeletion(queryClient, 'Study', [[7, 4]])

  // Act
  undoNewest(queryClient, [[7, 5]])
  const linesForHome = readNextLines(queryClient)
  undoNewest(queryClient, [[7, 6]])
  const linesForWork = readNextLines(queryClient)

  // Assert: each Undo asks for the revision that the one before it has just given.
  expect(linesForHome).toEqual([[7, 5]])
  expect(linesForWork).toEqual([[7, 6]])
})

// Value: protects=what a person changed on a Mac meanwhile; fails_when=an earlier Undo takes the line of the Mac along; no_claim=the message about lines that stayed.
test('a line that a Mac has changed between two deletions stays where the Mac put it', () => {
  // Arrange: the Mac made revision 3 of line 8, so the second deletion gave it 4.
  const queryClient = new QueryClient()
  addDeletion(queryClient, 'Work', [[8, 2]])
  addDeletion(queryClient, 'Home', [[8, 4]])

  // Act
  undoNewest(queryClient, [[8, 5]])

  // Assert: the server has no line 8 with revision 2 any more.
  expect(readNextLines(queryClient)).toEqual([[8, 2]])
})
