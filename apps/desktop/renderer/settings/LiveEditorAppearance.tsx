'use client'

/**
 * @fileoverview LiveEditor editor look-and-behavior controls (font family, size,
 * text color, clear-on-complete, and clear delay).
 *
 * These write the device workspace's preferences through the Settings preload
 * (main-owned, durable, and broadcast to the editor window). Split out of the old web-common
 * common settings card, and rendered in Appearance and in the LiveEditor section, outside
 * the IPC-gated note card, so a preload skew on the `liveEditor` bridge never hides
 * these DOM-only controls.
 *
 * @module renderer/settings/LiveEditorAppearance
 */
import {
  LIVE_EDITOR_CLEAR_DELAY_MAX_MS,
  LIVE_EDITOR_CLEAR_DELAY_MIN_MS,
  LIVE_EDITOR_CLEAR_DELAY_STEP_MS,
  LIVE_EDITOR_FONT_FAMILIES,
  LIVE_EDITOR_FONT_FAMILY_CLASS,
  LIVE_EDITOR_FONT_SIZE_MAX_PX,
  LIVE_EDITOR_FONT_SIZE_MIN_PX,
  LIVE_EDITOR_FONT_SIZE_STEP_PX,
  LIVE_EDITOR_TEXT_COLOR_PRESETS,
  LIVE_EDITOR_TOAST_DURATION_MAX_MS,
  LIVE_EDITOR_TOAST_DURATION_MIN_MS,
  LIVE_EDITOR_TOAST_DURATION_STEP_MS,
} from '@corelive/desktop-contract/live-editor-constants'
import { UserSettingsStateSchema } from '@corelive/desktop-contract/settings'
import { getThemeId } from '@corelive/live-editor/themes'
import { deriveThemeAxis } from '@corelive/live-editor/themes/axis'
import { Label } from '@corelive/live-editor/ui/label'
import {
  RadioGroup,
  RadioGroupItem,
} from '@corelive/live-editor/ui/radio-group'
import { Switch } from '@corelive/live-editor/ui/switch'
import { Pipette } from 'lucide-react'
import type { ReactElement } from 'react'

import { SegmentedChoice, SettingRow, SliderRow } from './SettingRow'
import { useSettings } from './SettingsProvider'
import {
  contrastRatio,
  isSameToTheEye,
  parseHex,
  READABLE_CONTRAST,
  readThemeColors,
  toHex,
} from './textContrast'
import { useThemePersistence } from './useThemePersistence'

/** A 6-digit `#rrggbb` — the only shape a native `<input type="color">` accepts, so
 * a preset (theme `var()`) or a 3/8-digit hex can't seed the picker's swatch. */
const SIX_DIGIT_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/
/** Picker swatch shown when the active color isn't a 6-digit hex (i.e. a preset is on). */
const LIVE_EDITOR_CUSTOM_COLOR_FALLBACK = '#000000'

/** The value of the radio button beside the color field; every other value is a color. */
const CUSTOM_COLOR_CHOICE = 'custom'
/** The first color of one's own where the colors of the theme cannot be read. */
const CUSTOM_COLOR_START = '#757575'
/** One color to choose. The ring around it, with a gap, marks the chosen one in every theme. */
const COLOR_DOT_CLASS =
  'relative flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-control-border ring-offset-2 ring-offset-background has-data-[state=checked]:ring-2 has-data-[state=checked]:ring-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-ring'
/** What a new person has. */
const DEFAULT_SETTINGS = UserSettingsStateSchema.parse({})

/**
 * Writes a duration of the workspace, which is kept in milliseconds, in seconds.
 * @example formatSeconds(500) // => '0.5 seconds'
 */
function formatSeconds(milliseconds: number): string {
  const seconds = milliseconds / 1000
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
}

/** Says in which of the modes a color is hard to read.
 * @example describeModes(['light', 'dark']) // => 'in light and in dark mode'
 */
const describeModes = (modes: readonly string[]): string =>
  `${modes.map((mode) => `in ${mode}`).join(' and ')} mode`

/**
 * Font, size and color of the note, in Appearance. {@link ElectronSettingsPage} shows it below {@link ThemeSettings}.
 *
 * Each change is saved at once and LiveEditor shows it at once.
 * @example <EditorTextSettings />
 */
export function EditorTextSettings(): ReactElement {
  const { settings, updateSettings } = useSettings()
  const { liveEditorFontFamily, liveEditorFontSize, liveEditorTextColor } =
    settings
  const { family, mode, resolvedMode, activeId } = deriveThemeAxis(
    useThemePersistence(),
  )
  const colors = readThemeColors(activeId)
  // In the Default palette, "Accent" is the color of plain text, so the choice would change nothing.
  const presets = LIVE_EDITOR_TEXT_COLOR_PRESETS.filter(
    ({ id, cssValue }) =>
      id !== 'accent' ||
      cssValue === liveEditorTextColor ||
      colors === null ||
      !isSameToTheEye(colors.accent, colors.text),
  )
  // A color that is none of the presets is one's own.
  const preset = presets.find(
    ({ cssValue }) => cssValue === liveEditorTextColor,
  )
  // A field of the type "color" shows only a 6-digit hex; a preset or an older value gives it the plain text color.
  const ownColor = SIX_DIGIT_HEX_PATTERN.test(liveEditorTextColor)
    ? liveEditorTextColor
    : colors
      ? toHex(colors.text)
      : LIVE_EDITOR_CUSTOM_COLOR_FALLBACK

  const chooseFont = (value: string): void => {
    const font = LIVE_EDITOR_FONT_FAMILIES.find((entry) => entry.id === value)
    if (font) updateSettings({ liveEditorFontFamily: font.id })
  }
  const chooseColor = (value: string): void =>
    updateSettings({
      liveEditorTextColor:
        value === CUSTOM_COLOR_CHOICE
          ? colors
            ? toHex(colors.text)
            : CUSTOM_COLOR_START
          : value,
    })

  // A preset follows the theme, so only a color of one's own can get too close to the page. Mode "System" brings
  // both pages in one day, and the other one would be a surprise at sunset.
  const rgb = parseHex(liveEditorTextColor)
  const usedModes =
    mode === 'system' ? (['light', 'dark'] as const) : [resolvedMode]
  const hardModes = usedModes.filter((used) => {
    const page = readThemeColors(getThemeId(family, used))?.page
    return rgb && page && contrastRatio(rgb, page) < READABLE_CONTRAST
  })

  return (
    <>
      <SettingRow
        id="live-editor-font"
        label="Font"
        description="For everything that you write."
        isWide
        onReset={
          liveEditorFontFamily === DEFAULT_SETTINGS.liveEditorFontFamily
            ? undefined
            : (): void => chooseFont(DEFAULT_SETTINGS.liveEditorFontFamily)
        }
      >
        <SegmentedChoice
          label="Font"
          describedBy="live-editor-font-description"
          value={liveEditorFontFamily}
          // Each name stands in its own face.
          options={LIVE_EDITOR_FONT_FAMILIES.map(({ id, label }) => ({
            value: id,
            label,
            className: LIVE_EDITOR_FONT_FAMILY_CLASS[id],
          }))}
          onChoose={chooseFont}
        />
      </SettingRow>
      <SliderRow
        id="live-editor-font-size"
        label="Font size"
        name="LiveEditor font size"
        description={`Between ${LIVE_EDITOR_FONT_SIZE_MIN_PX} and ${LIVE_EDITOR_FONT_SIZE_MAX_PX} pixels.`}
        value={liveEditorFontSize}
        standard={DEFAULT_SETTINGS.liveEditorFontSize}
        valueText={`${liveEditorFontSize}px`}
        widestText="100%"
        min={LIVE_EDITOR_FONT_SIZE_MIN_PX}
        max={LIVE_EDITOR_FONT_SIZE_MAX_PX}
        step={LIVE_EDITOR_FONT_SIZE_STEP_PX}
        onChange={(size) => updateSettings({ liveEditorFontSize: size })}
      />
      <SettingRow
        id="live-editor-text-color"
        label="Text color"
        description="Default and Soft fit every palette."
        isWide
        onReset={
          liveEditorTextColor === DEFAULT_SETTINGS.liveEditorTextColor
            ? undefined
            : (): void => chooseColor(DEFAULT_SETTINGS.liveEditorTextColor)
        }
        note={
          hardModes.length > 0 && (
            <p role="status" className="type-small leading-5">
              This color is hard to read {describeModes(hardModes)}. It stays
              the same in both; the other choices adapt.
            </p>
          )
        }
      >
        <div className="flex h-9 items-center justify-between gap-3">
          <RadioGroup
            aria-label="Text color"
            aria-describedby="live-editor-text-color-description"
            value={preset?.cssValue ?? CUSTOM_COLOR_CHOICE}
            onValueChange={chooseColor}
            className="flex items-center gap-2.5"
          >
            {presets.map(({ id, label, cssValue }) => (
              <Label
                key={id}
                title={label}
                className={COLOR_DOT_CLASS}
                style={{ backgroundColor: cssValue }}
              >
                <RadioGroupItem
                  value={cssValue}
                  aria-label={label}
                  className="sr-only"
                />
              </Label>
            ))}
            <span
              title="Custom"
              className={COLOR_DOT_CLASS}
              style={preset ? undefined : { backgroundColor: ownColor }}
            >
              <RadioGroupItem
                value={CUSTOM_COLOR_CHOICE}
                aria-label="Custom"
                className="sr-only"
              />
              {preset && <Pipette aria-hidden="true" className="size-3.5" />}
              {/* It lies over the whole dot, so a press opens the color picker of macOS. */}
              <input
                type="color"
                aria-label="Custom LiveEditor text color"
                value={ownColor}
                // The picker of macOS always gives a 6-digit hex.
                onChange={(event) => chooseColor(event.target.value)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
              />
            </span>
          </RadioGroup>
          <span className="type-small text-muted-foreground">
            {preset?.label ?? 'Custom'}
          </span>
        </div>
      </SettingRow>
    </>
  )
}

/**
 * What happens to a line after it is finished. {@link ElectronSettingsPage} shows it in the group
 * "When a line is finished". The times are kept in milliseconds and shown in seconds.
 * @example <FinishedLineSettings />
 */
export function FinishedLineSettings(): ReactElement {
  const { settings, updateSettings } = useSettings()
  const {
    liveEditorClearOnComplete,
    liveEditorClearDelayMs,
    liveEditorToastDurationMs,
  } = settings
  return (
    <>
      <SettingRow
        id="live-editor-clear-on-complete"
        label="Clear finished lines"
        description="Takes a line out of the note after you finish it. Details and Your year keep it. Off leaves finished lines in the note until you delete them."
      >
        <Switch
          id="live-editor-clear-on-complete"
          aria-describedby="live-editor-clear-on-complete-description"
          checked={liveEditorClearOnComplete}
          onCheckedChange={(checked) =>
            updateSettings({ liveEditorClearOnComplete: checked })
          }
        />
      </SettingRow>
      <SliderRow
        id="live-editor-clear-delay"
        label="Clear delay"
        name="LiveEditor clear delay"
        widestText="0.5 seconds"
        value={liveEditorClearDelayMs}
        standard={DEFAULT_SETTINGS.liveEditorClearDelayMs}
        valueText={
          liveEditorClearDelayMs === 0
            ? 'Instant'
            : formatSeconds(liveEditorClearDelayMs)
        }
        description={
          liveEditorClearOnComplete
            ? 'How long a finished line stays before it goes.'
            : 'Turn on “Clear finished lines” to use the delay.'
        }
        min={LIVE_EDITOR_CLEAR_DELAY_MIN_MS}
        max={LIVE_EDITOR_CLEAR_DELAY_MAX_MS}
        step={LIVE_EDITOR_CLEAR_DELAY_STEP_MS}
        disabled={!liveEditorClearOnComplete}
        onChange={(delay) => updateSettings({ liveEditorClearDelayMs: delay })}
      />
      <SliderRow
        id="live-editor-toast-duration"
        label="Show Undo for"
        widestText="0.5 seconds"
        value={liveEditorToastDurationMs}
        standard={DEFAULT_SETTINGS.liveEditorToastDurationMs}
        valueText={formatSeconds(liveEditorToastDurationMs)}
        description="How long Undo stands below the note. In Details you can undo at any time."
        min={LIVE_EDITOR_TOAST_DURATION_MIN_MS}
        max={LIVE_EDITOR_TOAST_DURATION_MAX_MS}
        step={LIVE_EDITOR_TOAST_DURATION_STEP_MS}
        onChange={(duration) =>
          updateSettings({ liveEditorToastDurationMs: duration })
        }
      />
    </>
  )
}
