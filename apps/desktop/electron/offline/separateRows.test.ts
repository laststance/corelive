import { randomUUID } from 'node:crypto'

import type { OfflineCompletion } from '@corelive/desktop-contract/offline-workspace-v2'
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
  expect(first.drafts[note]!.rows[1]!.id).not.toBe(id)
  expect(second.drafts).toEqual(first.drafts)
})

// Value: protects=the count of finished lines; fails_when=one of two finished lines loses its record, and somebody finishes it once more; no_claim=how two records came to one identity, which only an agent could do.
test('two finished lines with one identity both keep their records, and no third line gets one of them', () => {
  // Arrange
  const id = randomUUID()
  const [monday, tuesday] = [randomUUID(), randomUUID()]
  const workspace = buildDeviceWorkspace()
  const record = (completionId: string): OfflineCompletion => ({
    id: completionId,
    categoryId: note,
    originalCategoryId: note,
    title: 'Tea',
    rawText: 'Tea',
    lineId: id,
    lineIndex: 0,
    completedAt: 1,
    originalCompletedAt: 1,
    timezone: 'Asia/Tokyo',
    revision: 1,
    undoUntil: 1,
    cancelled: false,
    restored: false,
    remote: null,
    clearAfter: null,
    cleared: false,
  })
  workspace.completions = {
    [monday]: record(monday),
    [tuesday]: record(tuesday),
  }
  workspace.drafts[note]!.rows = [
    { id, text: '- [x] Tea', completionId: monday },
    { id, text: '- [x] Tea', completionId: tuesday },
    { id, text: '- [x] Tea', completionId: tuesday },
  ]

  // Act
  const { drafts, completions } = separateRows(workspace)

  // Assert
  const { rows } = drafts[note]!
  expect(rows.map(({ completionId }) => completionId)).toEqual([
    monday,
    tuesday,
    undefined,
  ])
  expect(new Set(rows.map((row) => row.id)).size).toBe(3)
  expect(completions[monday]!.lineId).toBe(rows[0]!.id)
  expect(completions[tuesday]!.lineId).toBe(rows[1]!.id)
})

// Value: protects=a line that was separated before; fails_when=it and a line that is separated now get one identity; no_claim=why the note has two lines with one identity again, which takes an older CoreLive.
test('a line that was separated in an earlier state of the note shares its identity with no later one', () => {
  // Arrange
  const id = randomUUID()
  const workspace = buildDeviceWorkspace({
    notes: { 1: 'Tea\nTea' },
    rowIds: { 1: [id, id] },
  })
  const separated = separateRows(structuredClone(workspace)).drafts[note]!
  workspace.drafts[note] = {
    revision: separated.revision + 1,
    rows: [
      { id, text: 'Tea' },
      { id, text: 'Tea' },
      { ...separated.rows[1]!, text: 'Milk' },
    ],
  }

  // Act
  const { rows } = separateRows(workspace).drafts[note]!

  // Assert
  expect(new Set(rows.map((row) => row.id)).size).toBe(3)
})
