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

// Value: protects=an agent that turns Compact Header on or off; fails_when=the tool refuses the setting, or drops its value; no_claim=the saving, which WorkspaceService covers.
test.each([true, false])(
  'an agent can set Compact Header to %s',
  (liveEditorCompactHeader) => {
    // Arrange
    const change = { expectedRevision: 0, patch: { liveEditorCompactHeader } }

    // Act
    const call = parseMcpCall('update_editor_preferences', change)

    // Assert
    expect(call.args).toEqual({
      expectedRevision: 0,
      patch: { liveEditorCompactHeader },
    })
  },
)

// Value: protects=the saved settings from a value that is no switch; fails_when="yes" counts as on, or the agent does not learn which field is wrong; no_claim=none beyond protects.
test('an agent that sets Compact Header to "yes" is refused and told the field', () => {
  // Arrange
  const change = {
    expectedRevision: 0,
    patch: { liveEditorCompactHeader: 'yes' },
  }

  // Act
  const send = (): unknown => parseMcpCall('update_editor_preferences', change)

  // Assert
  expect(send).toThrow(
    expect.objectContaining({
      code: 'invalid-input',
      detail: { fields: ['patch.liveEditorCompactHeader'] },
    }),
  )
})
