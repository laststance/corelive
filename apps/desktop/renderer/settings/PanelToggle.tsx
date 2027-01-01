'use client'

/**
 * @fileoverview One self-contained panel toggle row + the descriptor registry
 * the rows are driven by.
 *
 * They stand together in Settings ▸ LiveEditor ▸ Window. Each
 * row owns its own {@link usePanelSetting} (per-method skew guard, Arch-2), so an
 * outdated preload missing one setter hides only that row instead of the whole
 * section.
 *
 * @module components/electron/PanelToggle
 */

import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Switch } from '@corelive/live-editor/ui/switch'
import type { ReactElement, ReactNode } from 'react'

import {
  usePanelSetting,
  type PanelSettingConfig,
} from './hooks/usePanelSetting'
import { showMessage } from './lib/showMessage'
import { SettingRow } from './SettingRow'
import type { SettingName } from './settingsIndex'

/** The settings of the window that {@link PanelToggle} can show. */
type PanelSettingId =
  'show-on-all-desktops' | 'keep-on-top' | 'hide-when-switching-apps'

/**
 * LiveEditor keep-on-top pin (default OFF — a dump surface you summon, not one
 * that hovers permanently). NB: these methods live on the panels bridge, NOT the
 * `liveEditor` bridge, so this row degrades on a different preload axis than the
 * LiveEditor note card it sits beside.
 */
export const LIVE_EDITOR_PIN_SETTING: PanelSettingConfig = {
  defaultValue: false,
  get: async (api) => {
    if (typeof api.getLiveEditorAlwaysOnTop === 'function') {
      return api.getLiveEditorAlwaysOnTop()
    }
    if (typeof api.getBrainDumpAlwaysOnTop === 'function') {
      return api.getBrainDumpAlwaysOnTop()
    }
    return false
  },
  set: async (api, next) => {
    if (typeof api.setLiveEditorAlwaysOnTop === 'function') {
      return api.setLiveEditorAlwaysOnTop(next)
    }
    if (typeof api.setBrainDumpAlwaysOnTop === 'function') {
      return api.setBrainDumpAlwaysOnTop(next)
    }
    return next
  },
  available: (api) =>
    (typeof api.getLiveEditorAlwaysOnTop === 'function' &&
      typeof api.setLiveEditorAlwaysOnTop === 'function') ||
    (typeof api.getBrainDumpAlwaysOnTop === 'function' &&
      typeof api.setBrainDumpAlwaysOnTop === 'function'),
}

/**
 * Hides LiveEditor when the writer switches to another app (default OFF).
 * {@link ElectronSettingsPage} shows it under the pin; an older preload without the methods hides the row.
 */
export const LIVE_EDITOR_HIDE_ON_APP_SWITCH_SETTING: PanelSettingConfig = {
  defaultValue: false,
  get: async (api) => api.getLiveEditorHideOnAppSwitch(),
  set: async (api, next) => api.setLiveEditorHideOnAppSwitch(next),
  available: (api) =>
    typeof api.getLiveEditorHideOnAppSwitch === 'function' &&
    typeof api.setLiveEditorHideOnAppSwitch === 'function',
}

/**
 * Show-on-all-Spaces visibility for LiveEditor (default OFF), shown in Settings ▸
 * LiveEditor ▸ Window. The ⋯ menu of LiveEditor has the same switch.
 */
export const VISIBLE_ON_ALL_WORKSPACES_SETTING: PanelSettingConfig = {
  defaultValue: false,
  get: async (api) => api.getVisibleOnAllWorkspaces(),
  set: async (api, next) => api.setVisibleOnAllWorkspaces(next),
  available: (api) =>
    typeof api.getVisibleOnAllWorkspaces === 'function' &&
    typeof api.setVisibleOnAllWorkspaces === 'function',
}

interface PanelToggleProps<Id extends PanelSettingId> {
  id: Id
  /** Which panel boolean this row reads + writes. */
  setting: PanelSettingConfig
  /** Visible row label, also the accessible name unless `ariaLabel` overrides it. */
  label: SettingName<Id>
  /** Optional helper copy under the label. */
  description?: string
  /**
   * Optional self-describing accessible name when the visible `label` alone is
   * ambiguous out of section context. Keep `label` a substring of it to satisfy
   * WCAG 2.5.3 Label-in-Name.
   */
  ariaLabel?: string
  /** Extra disabled condition merged with the in-flight save (e.g. non-macOS). */
  disabled?: boolean
  /** Optional note rendered under the row (e.g. a platform caveat). */
  note?: ReactNode
  /** Gets each value that is shown, for a page where another setting depends on it. */
  onValue?: (value: boolean) => void
}

/**
 * A single labeled keep-on-top / visibility toggle backed by one panel setting.
 * Renders nothing when the setting's preload methods are absent (web or an
 * outdated desktop preload), so a skewed install simply omits the row rather
 * than showing a dead control or crashing the section.
 *
 * @param props - The setting descriptor plus its visible copy and disabled/note state.
 * @returns The toggle row, or null when the setting is unavailable on this preload.
 * @example
 * <PanelToggle id="keep-on-top" setting={LIVE_EDITOR_PIN_SETTING} label="Keep on top" />
 */
export const PanelToggle = function PanelToggle<Id extends PanelSettingId>({
  id,
  setting,
  label,
  description,
  ariaLabel,
  disabled,
  note,
  onValue,
}: PanelToggleProps<Id>): ReactElement | null {
  const { value, isReady, isSaving, error, available, apply } =
    usePanelSetting(setting)
  useCycleEffect(() => onValue?.(value), [onValue, value])

  // Hide the row entirely on web / an outdated preload (advisor: degrade a single
  // unavailable toggle by hiding it, never a per-toggle update card).
  if (!available) return null

  // Bridge Radix's (checked) callback to the async setter; `void` keeps this a
  // plain void event handler.
  const handleCheckedChange = (next: boolean): void => {
    void apply(next)
  }

  return (
    <SettingRow
      id={id}
      label={label}
      description={description}
      note={
        <>
          {note}
          {error && (
            <p
              // The window can be lower than this row, and nobody looks below its edge.
              ref={showMessage}
              role="alert"
              className="text-xs text-destructive"
            >
              {error}
            </p>
          )}
        </>
      }
    >
      <Switch
        id={id}
        aria-label={ariaLabel}
        aria-describedby={description ? `${id}-description` : undefined}
        checked={value}
        // Disabled until the saved value loads (so a tap can't act on the
        // default) and while a save is in flight, plus any caller condition.
        disabled={disabled || isSaving || !isReady}
        onCheckedChange={handleCheckedChange}
      />
    </SettingRow>
  )
}
