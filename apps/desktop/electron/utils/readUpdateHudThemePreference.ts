import type { OfflinePreferences } from '@corelive/desktop-contract/offline-workspace'
import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'

/**
 * Reads the desktop theme the update-download window (HUD) should paint, from
 * the offline editor's cached snapshot. Exists so the main-process policy
 * "only a ready workspace has a theme" is one tested function instead
 * of an untested closure: a reader that silently returned nothing would leave
 * every HUD on the Default fallback, which a System-appearance capture cannot
 * tell apart from success (#214). `main.ts` passes
 * `() => readUpdateHudThemePreference(offlineEditor?.controller.getSnapshot())`
 * to `AutoUpdater`, which calls it once when a HUD is created.
 *
 * @param snapshot - The controller's current snapshot, or `undefined` before the
 *   offline editor exists.
 * @returns
 * - the stored `workspace.preferences.theme` when the snapshot is `ready`
 * - `undefined` while the workspace opens or needs recovery, or without a snapshot, so the HUD
 *   falls back to the Default theme following the OS
 * @example
 * readUpdateHudThemePreference(readySnapshotWithTheme('harbor-dark')) // => 'harbor-dark'
 * readUpdateHudThemePreference({ phase: 'opening', generation: 3 })   // => undefined
 * readUpdateHudThemePreference(undefined)                             // => undefined
 */
export function readUpdateHudThemePreference(
  snapshot: OfflineEditorSnapshot | undefined,
): OfflinePreferences['theme'] | undefined {
  // Only a ready workspace carries account preferences; every other phase has none yet.
  if (snapshot?.phase !== 'ready') return undefined
  return snapshot.workspace.preferences.theme
}
