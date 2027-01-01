import { describe, expect, test } from 'vitest'

import { CategorySyncApplyInputSchema } from './category-sync'

const operationId = '00000000-0000-4000-8000-000000000001'

// Value: protects=server only accepts well-formed category wire operations; fails_when=a malformed or oversized apply payload is accepted or a valid one is altered; why_new=no schema test existed; seam=none; no_claim=server application
describe('CategorySyncApplyInputSchema', () => {
  test('round-trips a valid rename operation unchanged', () => {
    // Arrange
    const input = {
      operations: [
        {
          operationId,
          type: 'rename',
          serverId: 2,
          name: 'Reading',
          expected: { name: 'Books' },
        },
      ],
    }

    // Act
    const result = CategorySyncApplyInputSchema.safeParse(input)

    // Assert
    expect(result.data).toEqual(input)
  })

  test.each([
    ['empty batch', { operations: [] }],
    [
      'blank name',
      {
        operations: [
          {
            operationId,
            type: 'create',
            name: '  ',
            color: 'blue',
            parentId: null,
          },
        ],
      },
    ],
    [
      'non-uuid operation id',
      {
        operations: [
          { operationId: 'x', type: 'delete', serverId: 2, destinationId: 1 },
        ],
      },
    ],
    [
      'renameSet with one item',
      {
        operations: [
          {
            operationId,
            type: 'renameSet',
            items: [{ serverId: 2, name: 'A', expected: { name: 'B' } }],
          },
        ],
      },
    ],
  ])('rejects %s', (_label, input) => {
    // Arrange / Act
    const result = CategorySyncApplyInputSchema.safeParse(input)

    // Assert
    expect(result.success).toBe(false)
  })
})
