import { Switch } from '@corelive/live-editor/ui/switch'

import { SettingRow } from './SettingRow'
import { useSettings } from './SettingsProvider'

/**
 * The routine save/sync footer switch, plus the one calm message shown when a preference
 * write is refused.
 *
 * Saving, error alerts and recovery in Details stay active when the footer is hidden. Rendered
 * in the LiveEditor section of {@link ElectronSettingsPage}; reads and writes the device
 * workspace through {@link SettingsProvider}.
 *
 * @example <LiveEditorStatusSetting />
 */
export function LiveEditorStatusSetting() {
  const { settings, updateSettings, saveFailed } = useSettings()
  return (
    <SettingRow
      id="live-editor-show-status"
      label="Show save and sync status"
      description="One line below the note says what is saved. When something is not saved, LiveEditor always tells you."
      note={
        saveFailed && (
          <p
            className="type-small leading-5 text-muted-foreground"
            role="status"
          >
            Your settings could not be saved on this Mac. Your last saved
            choices are kept. Please try again.
          </p>
        )
      }
    >
      <Switch
        id="live-editor-show-status"
        aria-describedby="live-editor-show-status-description"
        checked={settings.liveEditorShowStatusBar}
        onCheckedChange={(checked) =>
          updateSettings({ liveEditorShowStatusBar: checked })
        }
      />
    </SettingRow>
  )
}
