import { Switch } from '@corelive/live-editor/ui/switch'

import { SettingRow } from './SettingRow'
import { useSettings } from './SettingsProvider'

/**
 * The switch for the lower header of LiveEditor, which leaves more room for the note.
 *
 * The owner gave it the name "Compact Header", so both words keep their capital letter. Rendered
 * first under "Around the note" in the LiveEditor section of {@link ElectronSettingsPage}; reads
 * and writes the device workspace through {@link SettingsProvider}.
 *
 * @example <CompactHeaderSetting />
 */
export function CompactHeaderSetting() {
  const { settings, updateSettings } = useSettings()
  return (
    <SettingRow
      id="live-editor-compact-header"
      label="Compact Header"
      description="The row of buttons above the note gets lower, and the text keeps its size."
    >
      <Switch
        id="live-editor-compact-header"
        aria-describedby="live-editor-compact-header-description"
        checked={settings.liveEditorCompactHeader}
        onCheckedChange={(checked) =>
          updateSettings({ liveEditorCompactHeader: checked })
        }
      />
    </SettingRow>
  )
}
