'use client'

import { Check, Monitor, Moon, Sun } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useId, useRef } from 'react'

import { cn } from '../cn'
import { getThemePreview } from '../themes/preview'
import { getThemeId } from '../themes/registry'
import { deriveThemeAxis } from '../themes/themeAxis'
import type { ThemeModeChoice, ThemePersistence } from '../themes/themeAxis'

import { Label } from './label'
import { RadioGroup, RadioGroupItem } from './radio-group'
import { ThemePreviewSwatch } from './ThemePreviewSwatch'
import { ToggleGroup, ToggleGroupItem } from './toggle-group'

/** Props of {@link ThemeSelector}. */
export interface ThemeSelectorProps {
  /** Host theme store: next-themes on the web, the preload preferences on the desktop. */
  persistence: ThemePersistence
  /** One sentence below "Mode", for a host where it is not clear what System follows. */
  modeHint?: string
  /** One sentence below "Palette", for a host whose previews need an explanation. */
  paletteHint?: string
  /** The device as its owner calls it, for the sentence about its light or dark setting. */
  device?: string
}

/** Label + icon for each mode-axis option (shared with the sidebar quick-switch). */
export const MODE_META: Record<
  ThemeModeChoice,
  { label: string; Icon: LucideIcon }
> = {
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
  system: { label: 'System', Icon: Monitor },
}

/**
 * Two-axis theme picker for the Settings page: a mode toggle (Light / Dark /
 * System) plus a family grid whose cards preview each family's real tokens at the
 * current mode. System is on only for the Default family (design Fork A —
 * every other family, Warm Cathedral included, is an explicit choice); while a
 * non-Default palette is active a helper line explains how to follow the device
 * setting. Picks flow through `useThemeAxis`, which maps the (family, mode) pair
 * to a stored theme id. It is host-agnostic: all reads and writes go through
 * `persistence`, so the web (next-themes) and the desktop (preload) share this one component.
 * @param props - {@link ThemeSelectorProps}.
 * @returns the Settings "Theme" section.
 * @example
 * <ThemeSelector persistence={persistence} />
 */
export const ThemeSelector = function ThemeSelector({
  persistence,
  modeHint,
  paletteHint,
  device = 'your device',
}: ThemeSelectorProps) {
  const {
    family,
    mode,
    isSystem,
    resolvedMode,
    availableModes,
    families,
    selectMode,
    setMode,
    selectFamily,
    mounted,
  } = deriveThemeAxis(persistence)

  // Trying a palette must not cost the choice to follow the Mac: going back to Default restores it.
  const wasSystem = useRef(false)
  const chooseMode = (value: string): void => {
    // A press on the mode that is on already sends an empty value, which changes nothing.
    if (value === '') return
    wasSystem.current = false
    selectMode(value)
  }
  const chooseFamily = (value: string): void => {
    if (persistence.hasSystemForAll) {
      selectFamily(value)
      return
    }
    if (value === 'default' && wasSystem.current) {
      wasSystem.current = false
      setMode('system')
      return
    }
    wasSystem.current ||= isSystem
    selectFamily(value)
  }

  // System only exists for Default, so every other palette gets the helper line.
  const showSystemHint = !availableModes.includes('system')
  // Per-instance id so aria-describedby never points at another picker's hint.
  const systemHintId = useId()
  /** True while an arrow key moves the focus through the modes. */
  const followsFocus = useRef(false)

  return (
    // The "Theme" CardTitle collapsed into the APPEARANCE section `<h2>`
    // (design-review flatten); this renders bare under that header.
    <div className="@container space-y-8">
      {/* Reserve approximate space until next-themes hydrates, so the selected
           state never flashes from the default to the stored theme. The height
           is a close estimate, not an exact match for the loaded picker. */}
      {!mounted ? (
        <div
          aria-hidden
          className="bg-muted/50 h-[26rem] rounded-md motion-safe:animate-pulse"
        />
      ) : (
        <>
          {/* Mode axis — Light / Dark, plus System for the Default family only. */}
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="settings-label">Mode</Label>
              {modeHint ? (
                <p className="type-small text-muted-foreground">{modeHint}</p>
              ) : null}
            </div>
            <ToggleGroup
              type="single"
              value={mode}
              onValueChange={chooseMode}
              // An arrow key chooses, like in the palettes below and in every other radio group.
              onKeyDown={({ key }) => {
                followsFocus.current = key.startsWith('Arrow')
              }}
              onKeyUp={() => {
                followsFocus.current = false
              }}
              className="min-h-11 w-full"
              aria-label="Theme mode"
              aria-describedby={showSystemHint ? systemHintId : undefined}
            >
              {(['light', 'dark', 'system'] as const).map((modeChoice) => {
                const { label, Icon } = MODE_META[modeChoice]
                return (
                  <ToggleGroupItem
                    key={modeChoice}
                    value={modeChoice}
                    // It stays in sight, so nobody has to search for it, and the sentence of the picker says why it is off.
                    disabled={!availableModes.includes(modeChoice)}
                    onFocus={() => {
                      if (followsFocus.current) chooseMode(modeChoice)
                    }}
                    aria-label={label}
                    data-testid={`theme-mode-${modeChoice}`}
                    className="flex-1 gap-1.5"
                  >
                    <Icon className="size-4" />
                    {label}
                  </ToggleGroupItem>
                )
              })}
            </ToggleGroup>
          </div>

          {/* Family axis — each card previews the family at the current mode. */}
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="settings-label">Palette</Label>
              {paletteHint ? (
                <p className="type-small text-muted-foreground">
                  {paletteHint}
                </p>
              ) : null}
            </div>
            <RadioGroup
              value={family}
              onValueChange={chooseFamily}
              aria-label="Theme palette"
              className="settings-theme-grid auto-rows-fr gap-3"
            >
              {families.map(({ family: familyId, label }) => {
                const previewId = getThemeId(familyId, resolvedMode)
                const isActive = familyId === family
                return (
                  <Label
                    key={familyId}
                    htmlFor={`theme-family-${familyId}`}
                    data-testid={`theme-family-card-${familyId}`}
                    className="relative block h-full min-w-0 cursor-pointer"
                  >
                    {/* sr-only radio is the `peer`; the card below shows its
                           keyboard focus via peer-focus-visible (a standard
                           Tailwind variant, no arbitrary selector). */}
                    <RadioGroupItem
                      id={`theme-family-${familyId}`}
                      value={familyId}
                      className="peer sr-only"
                    />

                    <div
                      className={cn(
                        'hover:bg-accent/50 flex h-full w-full min-w-0 flex-col gap-2 rounded-lg border p-3 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background motion-reduce:transition-none',
                        isActive && 'border-primary ring-2 ring-primary',
                      )}
                    >
                      <ThemePreviewSwatch
                        preview={getThemePreview(previewId)}
                        className="h-12 w-full"
                      />

                      <span className="type-body flex min-h-6 items-center justify-between gap-1 font-medium leading-5">
                        <span className="min-w-0 break-words">{label}</span>
                        <span className="size-4 shrink-0">
                          {isActive && (
                            <Check className="size-4 text-primary" />
                          )}
                        </span>
                      </span>
                    </div>
                  </Label>
                )
              })}
            </RadioGroup>
            {/* Non-Default palettes have no System mode; name both steps, since picking Default alone
                keeps the current Light/Dark choice. Below the palettes it moves none of them. */}
            {/* Its room is always there, so nothing below moves when it comes. */}
            {!persistence.hasSystemForAll && (
              <div className="min-h-10 sm:min-h-5">
                {showSystemHint && (
                  <p
                    id={systemHintId}
                    className="type-small text-muted-foreground"
                  >
                    To follow {device}&apos;s light or dark setting, choose the
                    Default palette, then select System.
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
