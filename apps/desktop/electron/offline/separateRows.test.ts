import { randomUUID } from 'node:crypto'

import { expect, test } from 'vitest'

import { buildDeviceWorkspace, categoryUuid } from './deviceWorkspaceFixture'
import { separateRows } from './separateRows'

const note = categoryUuid(1)

// Value: protects=the tie of a finished line to its record; fails_when=the open line above keeps the identity, and Undo in Details does not find the finished one; no_claim=which of two open lines keeps it.
test('the finished one of two lines with one identity stays the line of its record', () => {
  // Arrange
  const id = randomUUID()
  const completionId = randomUUID()
  const workspace = buildDeviceWorkspace()
  workspace.drafts[note]!.rows = [
    { id, text: 'Tea' },
    { id, text: '- [x] Tea', completionId },
    { id, text: 'Tea' },
  ]

  // Act
  const { rows } = separateRows(workspace).drafts[note]!

  // Assert
  expect(rows.map(({ text }) => text)).toEqual(['Tea', '- [x] Tea', 'Tea'])
  expect(rows[1]).toEqual({ id, text: '- [x] Tea', completionId })
  expect(new Set(rows.map((row) => row.id)).size).toBe(3)
})

// Value: protects=a line that somebody changes after a failed save; fails_when=the storage thread reads the file again and calls the line by another name than the editor, so the old and the new words both stay; no_claim=the save itself.
test('a file that is read twice gives the separated line the same identity', () => {
  // Arrange
  const id = randomUUID()
  const workspace = buildDeviceWorkspace({
    notes: { 1: 'Tea\nTea' },
    rowIds: { 1: [id, id] },
  })

  // Act
  const first = separateRows(structuredClone(workspace))
  const second = separateRows(structuredClone(workspace))

  // Assert
  expect(second.drafts).toEqual(first.drafts)
})
