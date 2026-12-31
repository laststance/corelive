import { expect, test } from 'vitest'

import { parseMcpCall } from './tools'

const id = '00000000-0000-4000-8000-0000000000a1'

// Value: protects=a category that an agent has not read; fails_when=the dashboard's version is accepted without naming it; no_claim=the comparison, which WorkspaceService covers.
test('choosing a version of a task needs the category the agent read', () => {
  const choice = {
    completionId: id,
    choice: 'server',
    expectedLocalRevision: 1,
    expectedRemoteRevision: 2,
  }
  expect(() => parseMcpCall('resolve_completion_conflict', choice)).toThrow()
  expect(() =>
    parseMcpCall('resolve_completion_conflict', {
      ...choice,
      expectedRemoteCategoryId: id,
    }),
  ).not.toThrow()
})
