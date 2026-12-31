import { expect, test } from 'vitest'

import { toLineKey } from './lineKey'
import { toBatches } from './toBatches'

// Value: protects=every checked entry is sent once, to the procedure for its kind; fails_when=a line and a task share a request, or a request is larger than the server takes; no_claim=the requests themselves.
test('lines from the Mac go together and old tasks go one by one, in their order', () => {
  // Act
  const batches = toBatches(
    [toLineKey(7), toLineKey(8), 7, 9, toLineKey(3)],
    false,
  )

  // Assert
  expect(batches).toEqual([[-7, -8], [7], [9], [-3]])
})

test('no request has more lines than the server takes', () => {
  // Arrange
  const keys = Array.from({ length: 250 }, (_, index) => toLineKey(index + 1))

  // Act
  const batches = toBatches(keys, false)

  // Assert
  expect(batches.map(({ length }) => length)).toEqual([100, 100, 50])
  expect(batches.flat()).toEqual(keys)
})
