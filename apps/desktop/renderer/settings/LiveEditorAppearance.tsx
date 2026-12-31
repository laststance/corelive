'use client'

/**
 * @fileoverview LiveEditor editor look-and-behavior controls (font family, size,
 * text color, clear-on-complete, and clear delay).
 *
 * These write the device workspace's preferences through the Settings preload
 * (main-owned, durable, and broadcast to the editor window). Split out of the old web-common
 * common settings card, and rendered as two groups of the LiveEditor section, outside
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
import { Button } from '@corelive/live-editor/ui/button'
import { Label } from '@corelive/live-editor/ui/label'
import {
  RadioGroup,
  RadioGroupItem,
} from '@corelive/live-editor/ui/radio-group'
import { Switch } from '@corelive/live-editor/ui/switch'
import { useRef, type ReactElement } from 'react'

import { SettingRow, SliderRow } from './SettingRow'
import { useSettings } from './SettingsProvider'
import {
  contrastRatio,
  isSameToTheEye,
  parseHex,
  READABLE_CONTRAST,
  toHex,
  usePageColors,
} from './textContrast'

/** A 6-digit `#rrggbb` — the only shape a native `<input type="color">` accepts, so
 * a preset (theme `var()`) or a 3/8-digit hex can't seed the picker's swatch. */
const SIX_DIGIT_HEX_PATTERN = /^#[0-9a-fA-F]{6}$/
/** Picker swatch shown when the active color isn't a 6-digit hex (i.e. a preset is on). */
const LIVE_EDITOR_CUSTOM_COLOR_FALLBACK = '#000000'

/** The value of the radio button beside the color field; every other value is a color. */
const CUSTOM_COLOR_CHOICE = 'custom'
/** The first color of one's own where the colors of the theme cannot be read. */
const CUSTOM_COLOR_START = '#757575'
/** What a new person has. */
const DEFAULT_SETTINGS = UserSettingsStateSchema.parse({})
/** The three settings that "Reset text" brings back. */
const DEFAULT_TEXT = {
  liveEditorFontFamily: DEFAULT_SETTINGS.liveEditorFontFamily,
  liveEditorFontSize: DEFAULT_SETTINGS.liveEditorFontSize,
  liveEditorTextColor: DEFAULT_SETTINGS.liveEditorTextColor,
}

/**
 * Writes a duration of the workspace, which is kept in milliseconds, in seconds.
 * @example formatSeconds(500) // => '0.5 seconds'
 */
function formatSeconds(milliseconds: number): string {
  const seconds = milliseconds / 1000
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
}

/**
 * Font, size and color of the note. {@link ElectronSettingsPage} shows it in the group "Text".
 *
 * Each change is saved at once and LiveEditor shows it at once.
 * @example <EditorTextSettings />
 */
export function EditorTextSettings(): ReactElement {
  const { settings, updateSettings } = useSettings()
  const { liveEditorFontFamily, liveEditorFontSize, liveEditorTextColor } =
    settings
  const colors = usePageColors()
  const fontGroup = useRef<HTMLDivElement>(null)
  // The active color is "custom" when it matches none of the themed presets —
  // then no preset radio is selected and the native picker owns the choice.
  const isCustomLiveEditorColor = !LIVE_EDITOR_TEXT_COLOR_PRESETS.some(
    (preset) => preset.cssValue === liveEditorTextColor,
  )
  // `<input type="color">` can only display a 6-digit hex; fall back to a
  // neutral swatch while a (non-hex) preset is active so the control still renders.
  const liveEditorCustomColorValue = SIX_DIGIT_HEX_PATTERN.test(
    liveEditorTextColor,
  )
    ? liveEditorTextColor
    : colors
      ? toHex(colors.text)
      : LIVE_EDITOR_CUSTOM_COLOR_FALLBACK

  const handleLiveEditorFontFamilyChange = (value: string): void => {
    // RadioGroup yields a bare string; resolve it against the registry so the id
    // narrows to a LiveEditorFontFamilyId without an unsafe cast.
    const family = LIVE_EDITOR_FONT_FAMILIES.find((entry) => entry.id === value)
    if (!family) return
    updateSettings({ liveEditorFontFamily: family.id })
  }

  const handleLiveEditorTextColorPresetChange = (value: string): void => {
    // RadioGroup values ARE the preset cssValue strings, stored verbatim.
    updateSettings({
      liveEditorTextColor:
        value === CUSTOM_COLOR_CHOICE
          ? colors
            ? toHex(colors.text)
            : CUSTOM_COLOR_START
          : value,
    })
  }

  const customColor = parseHex(liveEditorTextColor)
  // A preset follows the theme, so only a color of one's own can get too close to the page.
  const isHardToRead =
    colors !== null &&
    customColor !== null &&
    contrastRatio(customColor, colors.page) < READABLE_CONTRAST
  // In the Default palette, "Accent" is the color of plain text, so the choice would change nothing.
  const presets = LIVE_EDITOR_TEXT_COLOR_PRESETS.filter(
    ({ id, cssValue }) =>
      id !== 'accent' ||
      cssValue === liveEditorTextColor ||
      colors === null ||
      !isSameToTheEye(colors.accent, colors.text),
  )
  const isDefaultText =
    liveEditorFontFamily === DEFAULT_TEXT.liveEditorFontFamily &&
    liveEditorFontSize === DEFAULT_TEXT.liveEditorFontSize &&
    liveEditorTextColor === DEFAULT_TEXT.liveEditorTextColor

  return (
    <>
      {/* Font family — the three stock faces; each label previews its own. */}
      <div className="space-y-2">
        <span className="settings-label">Font</span>
        <RadioGroup
          ref={fontGroup}
          aria-label="LiveEditor font family"
          value={liveEditorFontFamily}
          onValueChange={handleLiveEditorFontFamilyChange}
          className="settings-options gap-2"
        >
          {LIVE_EDITOR_FONT_FAMILIES.map((family) => (
            <div key={family.id} className="flex items-center gap-2">
              <RadioGroupItem
                id={`live-editor-font-${family.id}`}
                value={family.id}
              />

              <Label
                htmlFor={`live-editor-font-${family.id}`}
                className="type-body leading-5"
              >
                {/* Preview each option in its own face via the same utility
                     class the editor applies, so picker and surface agree. */}
                <span className={LIVE_EDITOR_FONT_FAMILY_CLASS[family.id]}>
                  {family.label}
                </span>
              </Label>
            </div>
          ))}
        </RadioGroup>
      </div>
      <SliderRow
        id="live-editor-font-size"
        label="Font size"
        name="LiveEditor font size"
        value={liveEditorFontSize}
        valueText={`${liveEditorFontSize}px`}
        min={LIVE_EDITOR_FONT_SIZE_MIN_PX}
        max={LIVE_EDITOR_FONT_SIZE_MAX_PX}
        step={LIVE_EDITOR_FONT_SIZE_STEP_PX}
        onChange={(size) => updateSettings({ liveEditorFontSize: size })}
      />
      {/* Text color — theme-aware presets, or a custom color (Presets First). */}
      <div className="space-y-2">
        <span className="settings-label">Text color</span>
        <RadioGroup
          aria-label="LiveEditor text color"
          value={
            isCustomLiveEditorColor ? CUSTOM_COLOR_CHOICE : liveEditorTextColor
          }
          onValueChange={handleLiveEditorTextColorPresetChange}
          className="settings-options gap-2"
        >
          {presets.map((preset) => (
            <div key={preset.id} className="flex items-center gap-2">
              <RadioGroupItem
                id={`live-editor-text-color-${preset.id}`}
                value={preset.cssValue}
              />

              <Label
                htmlFor={`live-editor-text-color-${preset.id}`}
                className="type-body flex items-center gap-2 leading-5"
              >
                <span
                  aria-hidden
                  className="inline-block h-3 w-3 rounded-full border"
                  style={{ backgroundColor: preset.cssValue }}
                />

                {preset.label}
              </Label>
            </div>
          ))}
          {/* Custom color — native picker; choosing one overrides the presets. */}
          <div className="flex items-center gap-2">
            <RadioGroupItem
              id="live-editor-text-color-own"
              value={CUSTOM_COLOR_CHOICE}
            />
            <Label
              htmlFor="live-editor-text-color-own"
              className="type-body leading-5"
            >
              Custom
            </Label>
            <input
              id="live-editor-text-color-custom"
              type="color"
              aria-label="Custom LiveEditor text color"
              title="Choose a color"
              value={liveEditorCustomColorValue}
              // Inline (not useCallback) — a fresh handler on an intrinsic
              // element is free. The native picker emits a 6-digit hex; store it
              // verbatim as the (custom) color.
              onChange={(event) =>
                updateSettings({ liveEditorTextColor: event.target.value })
              }
              className="pointer-coarse:size-11 size-8 shrink-0 cursor-pointer rounded border bg-transparent"
            />
          </div>
        </RadioGroup>
        {isHardToRead && (
          <p role="status" className="type-small leading-5">
            This color is hard to read on the page of the note. It stays the
            same in light and dark mode; the other choices adapt.
          </p>
        )}
      </div>
      {!isDefaultText && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            updateSettings(DEFAULT_TEXT)
            // The button goes away with its press, so the keyboard goes on at the first of the three settings.
            fontGroup.current
              ?.querySelector<HTMLElement>('[role="radio"]')
              ?.focus()
          }}
        >
          Reset text
        </Button>
      )}
    </>
  )
}

/**
 * What happens to a line after it is finished. {@link ElectronSettingsPage} shows it in the group
 * "Finished lines". The times are kept in milliseconds and shown in seconds.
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
