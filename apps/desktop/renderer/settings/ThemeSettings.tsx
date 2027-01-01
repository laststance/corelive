import { getThemeId } from '@corelive/live-editor/themes'
import { deriveThemeAxis } from '@corelive/live-editor/themes/axis'
import { getThemePreview } from '@corelive/live-editor/themes/preview'
import { Label } from '@corelive/live-editor/ui/label'
import {
  RadioGroup,
  RadioGroupItem,
} from '@corelive/live-editor/ui/radio-group'
import { Check } from 'lucide-react'

import { SegmentedChoice, SettingRow } from './SettingRow'
import { useThemePersistence } from './useThemePersistence'

const MODES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const

/**
 * Mode and palette of every window of CoreLive on this Mac, the first two rows of Appearance.
 *
 * Seven palettes stand in a list, because a grid of them has a hole. Each has its colors in the mode that
 * is on now. Every palette can follow the Mac between light and dark.
 * {@link ElectronSettingsPage} renders it, and a choice is saved at once ({@link useThemePersistence}).
 * @example <ThemeSettings />
 */
export function ThemeSettings() {
  const { family, families, mode, resolvedMode, selectFamily, selectMode } =
    deriveThemeAxis(useThemePersistence())
  return (
    <>
      <SettingRow
        id="theme-mode"
        label="Mode"
        description="System follows your Mac."
        isWide
      >
        <SegmentedChoice
          label="Mode"
          describedBy="theme-mode-description"
          value={mode}
          options={MODES}
          onChoose={selectMode}
        />
      </SettingRow>
      <SettingRow
        id="theme-palette"
        label="Palette"
        description="Colors every window. The squares show your days, from empty to full."
        isWide
      >
        <RadioGroup
          value={family}
          onValueChange={selectFamily}
          aria-label="Palette"
          aria-describedby="theme-palette-description"
          className="gap-0 rounded-md border border-control-border"
        >
          {families.map(({ family: id, label }) => {
            const { surface, accent, heatmap } = getThemePreview(
              getThemeId(id, resolvedMode),
            )
            return (
              <Label
                key={id}
                htmlFor={`theme-family-${id}`}
                className="relative flex h-8 cursor-pointer items-center gap-2.5 px-2.5 type-body leading-5 first:rounded-t-[7px] last:rounded-b-[7px] hover:bg-foreground/5 has-data-[state=checked]:bg-foreground/10 has-data-[state=checked]:font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-inset pointer-coarse:h-11"
              >
                <RadioGroupItem
                  id={`theme-family-${id}`}
                  value={id}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className="flex h-4 shrink-0 items-center overflow-hidden rounded-sm border"
                  style={{ backgroundColor: surface }}
                >
                  <span
                    className="mx-1.5 size-2 rounded-full"
                    style={{ backgroundColor: accent }}
                  />
                  {heatmap.map((color, level) => (
                    <span
                      key={level}
                      className="h-full w-3"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1">{label}</span>
                {id === family && (
                  <Check aria-hidden="true" className="size-4 shrink-0" />
                )}
              </Label>
            )
          })}
        </RadioGroup>
      </SettingRow>
    </>
  )
}
