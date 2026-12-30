import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { describe, expect, test } from 'vitest'

import { buildDeviceWorkspace } from '../offline/deviceWorkspaceFixture'
import { workspaceView } from '../offline/workspace-worker-protocol'

import { readUpdateHudThemePreference } from './readUpdateHudThemePreference'

/**
 * Builds a ready snapshot of a workspace whose saved desktop theme is `theme`.
 * @param theme - The stored `preferences.theme` value.
 * @example readySnapshotWithTheme('harbor-dark')
 */
function readySnapshotWithTheme(theme: string): OfflineEditorSnapshot {
  const workspace = buildDeviceWorkspace()
  workspace.preferences.theme = theme
  return {
    phase: 'ready',
    generation: 2,
    sync: {
      state: 'local-only',
      waitingCount: 0,
      lastSyncedAt: null,
      boundEmail: null,
    },
    workspace: workspaceView(workspace),
  }
}

describe('update-download window theme source (#214)', () => {
  test('paints the HUD with the theme saved in a ready desktop workspace', () => {
    // Arrange
    const snapshot = readySnapshotWithTheme('harbor-dark')

    // Act
    const theme = readUpdateHudThemePreference(snapshot)

    // Assert
    expect(theme).toBe('harbor-dark')
  })

  test('passes a stored System choice through unchanged', () => {
    // Arrange
    const snapshot = readySnapshotWithTheme('system')

    // Act
    const theme = readUpdateHudThemePreference(snapshot)

    // Assert
    expect(theme).toBe('system')
  })

  test.each(['opening', 'recovery'] as const)(
    'falls back to the Default theme while the workspace is in %s (no theme known yet)',
    (phase) => {
      // Arrange
      const snapshot: OfflineEditorSnapshot = { phase, generation: 2 }

      // Act
      const theme = readUpdateHudThemePreference(snapshot)

      // Assert
      expect(theme).toBeUndefined()
    },
  )

  test('falls back to the Default theme before the offline editor exists', () => {
    // Arrange + Act
    const theme = readUpdateHudThemePreference(undefined)

    // Assert
    expect(theme).toBeUndefined()
  })
})
