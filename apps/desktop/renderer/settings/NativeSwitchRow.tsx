import { useCycleEffect } from '@corelive/live-editor/hooks/use-cycle-effect'
import { Switch } from '@corelive/live-editor/ui/switch'
import { useRef, useState } from 'react'

import { log } from './lib/log'
import { showMessage } from './lib/showMessage'
import { SettingRow } from './SettingRow'
import type { SettingName } from './settingsIndex'

/** The settings that macOS or config.json keeps. */
type NativeSettingId =
  'show-in-dock' | 'show-in-menu-bar' | 'start-at-login' | 'chrome-extension'

/** Props of {@link NativeSwitchRow}. */
interface NativeSwitchRowProps<Id extends NativeSettingId> {
  /** DOM id of the switch; the description gets `${id}-description`. */
  id: Id
  label: SettingName<Id>
  description: string
  /** Reads the confirmed native value (login item or config.json). */
  load: () => Promise<boolean>
  /** Applies the value natively; resolves false when main could not apply it. */
  save: (checked: boolean) => Promise<boolean>
  /** Shown until the first native read resolves. */
  defaultValue: boolean
  /** Gets every confirmed value, for a page that has to compare two switches. */
  onConfirmed?: (checked: boolean) => void
  /** False where the setting would not last. The row is left out then, except when it is on and somebody may want it off. */
  canTurnOn?: boolean
}

/**
 * One window-chrome switch whose single source of truth is native (login item or config.json).
 *
 * Loads the confirmed value on mount, applies a change through main first and only then shows
 * it, so the toggle never claims a state that was not applied (hide app icon, show in menu bar,
 * start at login, the Chrome extension). {@link ElectronSettingsPage} and {@link ChromeSettings} show it.
 *
 * @example
 * <NativeSwitchRow id="start-at-login" label="Start at login" description="…" defaultValue={false} load={read} save={write} />
 */
export function NativeSwitchRow<Id extends NativeSettingId>({
  id,
  label,
  description,
  load,
  save,
  defaultValue,
  onConfirmed,
  canTurnOn = true,
}: NativeSwitchRowProps<Id>) {
  const [checked, setChecked] = useState(defaultValue)
  /** The row stays after it was turned off, so that nobody wonders where it went. */
  const [wasOn, setWasOn] = useState(false)
  const [isRefused, setIsRefused] = useState(false)
  const isSaving = useRef(false)
  useCycleEffect(() => {
    let alive = true
    load()
      .then((value) => {
        if (!alive) return
        setChecked(value)
        setWasOn(value)
        onConfirmed?.(value)
      })
      .catch((error: unknown) => log.error(`Failed to load ${id}:`, error))
    return (): void => {
      alive = false
    }
  }, [id, load, onConfirmed])
  const change = async (next: boolean): Promise<void> => {
    // The switch still shows the old value, so a second press would only ask for the same again.
    if (isSaving.current) return
    isSaving.current = true
    setIsRefused(false)
    try {
      // A refusal keeps the previous state so the toggle stays truthful, and says so.
      if (await save(next)) {
        setChecked(next)
        onConfirmed?.(next)
      } else setIsRefused(true)
    } catch (error) {
      log.error(`Failed to update ${id}:`, error)
      setIsRefused(true)
    } finally {
      isSaving.current = false
    }
  }
  if (!canTurnOn && !wasOn) return null
  return (
    <SettingRow
      id={id}
      label={label}
      description={description}
      note={
        isRefused && (
          <p
            ref={showMessage}
            role="alert"
            className="text-xs text-destructive"
          >
            Could not change this setting. Please try again.
          </p>
        )
      }
    >
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        checked={checked}
        disabled={!canTurnOn && !checked}
        onCheckedChange={(next) => void change(next)}
      />
    </SettingRow>
  )
}
