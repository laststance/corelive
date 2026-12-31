import { Switch } from '@corelive/live-editor/ui/switch'

import { SettingRow } from './SettingRow'
import { useSettings } from './SettingsProvider'

/**
 * Controls Today Ember, the opt-in cell above the note (moved from the web
 * `TaskSettings`, which only ever drove the desktop panel).
 *
 * Rendered in the LiveEditor section of {@link ElectronSettingsPage}.
 *
 * @example <TodayEmberSetting />
 */
export function TodayEmberSetting() {
  const { settings, updateSettings } = useSettings()
  return (
    <SettingRow
      id="show-today-ember"
      label="Show Today Ember"
      description="A small colored square above the note counts the lines you finish today."
    >
      <Switch
        id="show-today-ember"
        aria-describedby="show-today-ember-description"
        checked={settings.showTodayEmber}
        onCheckedChange={(checked) =>
          updateSettings({ showTodayEmber: checked })
        }
      />
    </SettingRow>
  )
}
