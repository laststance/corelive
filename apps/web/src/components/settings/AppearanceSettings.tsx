'use client'

import { THEME_FAMILY_LABEL } from '@corelive/live-editor/themes'
import { deriveThemeAxis } from '@corelive/live-editor/themes/axis'
import { ThemeSelector } from '@corelive/live-editor/ui/ThemeSelector'
import { CircleAlert } from 'lucide-react'
import { useRef, useState, type ReactElement } from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useNextThemesPersistence } from '@/hooks/useThemeAxis'
import { cn } from '@/lib/utils'
import {
  useDashboardThemeStatus,
  useDashboardThemeRetry,
  type ThemeSaveStatus,
} from '@/providers/DashboardAppearanceProvider'

import { SettingsSection } from './SettingsSection'

/** How long "Saved." stands; nobody has to read it twice. */
const SAVED_STANDS_MS = 6_000

/** What the section says about the last choice. */
const STATUS_TEXT: Record<ThemeSaveStatus, string> = {
  idle: '',
  pending: 'Saving…',
  paused: 'You are offline. This is saved when you are back online.',
  success: 'Saved.',
  error: 'Not saved, so your old theme is back.',
  'error-kept': 'Not saved. It stays only until you leave this page.',
}

/**
 * Lets a person choose the theme of the Dashboard, and go back to the one from before their visit.
 *
 * CoreLive for Mac has its own setting, so the section says which screens it changes. The Settings
 * page renders it first.
 * @returns The Theme section with the shared picker.
 * @example <AppearanceSettings />
 */
export function AppearanceSettings(): ReactElement {
  const persistence = useNextThemesPersistence()
  const status = useDashboardThemeStatus()
  const pickerRef = useRef<HTMLDivElement>(null)
  /** The arrow keys try one palette after the other, so Undo skips all of them. */
  const [themeBeforeVisit, setThemeBeforeVisit] = useState<string | null>(null)
  const retry = useDashboardThemeRetry()
  const [isSavedOld, setIsSavedOld] = useState(false)
  useCycleEffect(() => {
    setIsSavedOld(false)
    if (status !== 'success') return
    const timer = setTimeout(() => setIsSavedOld(true), SAVED_STANDS_MS)
    return (): void => clearTimeout(timer)
  }, [status, persistence.value])
  const chooseTheme = (theme: string): void => {
    setThemeBeforeVisit((first) => first ?? persistence.value ?? null)
    persistence.setValue(theme)
    requestAnimationFrame(() =>
      document.activeElement
        ?.closest('label')
        ?.scrollIntoView({ block: 'nearest' }),
    )
  }
  const text = isSavedOld && status === 'success' ? '' : STATUS_TEXT[status]
  const hasFailed = status === 'error' || status === 'error-kept'
  const isChanged =
    themeBeforeVisit !== null && themeBeforeVisit !== persistence.value

  return (
    <SettingsSection
      id="theme"
      title="Theme"
      description="The colors of this website, in every browser where you are signed in."
    >
      <div
        ref={pickerRef}
        // The bar below must not cover the palette that was just chosen.
        className="settings-section [&_label]:scroll-mb-32"
      >
        <ThemeSelector
          persistence={{ ...persistence, setValue: chooseTheme }}
          paletteHint="The strip in each picture shows the colors of your days, from 0 finished lines to 7 or more."
        />
      </div>
      {/* In view for every palette, also for the last one on a phone. Its room is always there. */}
      <div
        className={cn(
          'mt-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-1 text-sm text-muted-foreground',
          (isChanged || text !== '') &&
            'sticky bottom-0 border-t bg-background',
        )}
      >
        <p
          role="status"
          className={cn(
            'flex items-center gap-1.5',
            hasFailed && 'text-destructive',
          )}
        >
          {hasFailed ? (
            <CircleAlert aria-hidden="true" className="size-4" />
          ) : null}
          {text}
        </p>
        {retry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-foreground pointer-coarse:min-w-11"
            onClick={retry}
          >
            Try again
          </Button>
        ) : null}
        {isChanged ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-foreground pointer-coarse:min-w-11"
            onClick={() => {
              persistence.setValue(themeBeforeVisit)
              setThemeBeforeVisit(null)
              // The button is gone now; the picker shows what is chosen again.
              requestAnimationFrame(() =>
                pickerRef.current
                  ?.querySelector<HTMLElement>(
                    '[role="radiogroup"][aria-label="Theme palette"] [role="radio"][data-state="checked"]',
                  )
                  ?.focus(),
              )
            }}
          >
            Undo
          </Button>
        ) : null}
        {isChanged ? <p>Before: {describeTheme(themeBeforeVisit)}</p> : null}
      </div>
    </SettingsSection>
  )
}

/** Writes a stored theme with the words of its card and its mode.
 * @example describeTheme('cathedral-light') // => 'Warm Cathedral, Light'
 */
function describeTheme(theme: string): string {
  const { family, mode } = deriveThemeAxis({
    value: theme,
    resolvedValue: theme,
    systemValue: undefined,
    setValue: () => undefined,
    mounted: true,
    hasSystemForAll: true,
  })
  return `${THEME_FAMILY_LABEL[family]}, ${mode.charAt(0).toUpperCase()}${mode.slice(1)}`
}
