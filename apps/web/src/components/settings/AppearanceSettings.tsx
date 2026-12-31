'use client'

import { ThemeSelector } from '@corelive/live-editor/ui/ThemeSelector'
import { useRef, useState, type ReactElement } from 'react'

import { Button } from '@/components/ui/button'
import { useNextThemesPersistence } from '@/hooks/useThemeAxis'
import { cn } from '@/lib/utils'
import {
  useDashboardThemeStatus,
  type ThemeSaveStatus,
} from '@/providers/DashboardAppearanceProvider'

import { SettingsSection } from './SettingsSection'

/** What the section says about the last choice. */
const STATUS_TEXT: Record<ThemeSaveStatus, string> = {
  idle: '',
  pending: 'Saving…',
  paused: 'You are offline. This is saved when you are back online.',
  success: 'Saved.',
  error: 'Not saved. Choose it again.',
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
  const chooseTheme = (theme: string): void => {
    setThemeBeforeVisit((first) => first ?? persistence.value ?? null)
    persistence.setValue(theme)
  }
  const isChanged =
    themeBeforeVisit !== null && themeBeforeVisit !== persistence.value

  return (
    <SettingsSection
      id="theme"
      title="Theme"
      description="The colors of this website, in every browser where you are signed in."
    >
      <div ref={pickerRef} className="settings-section">
        <ThemeSelector
          persistence={{ ...persistence, setValue: chooseTheme }}
          paletteHint="The strip in each picture shows the colors of your days, from 0 finished lines to 7 or more."
        />
      </div>
      {/* In view for every palette, also for the last one on a phone. Its room is always there. */}
      <div
        className={cn(
          'mt-3 flex min-h-11 flex-wrap items-center gap-x-3 text-sm text-muted-foreground',
          (isChanged || status !== 'idle') &&
            'sticky bottom-0 border-t bg-background',
          status === 'error' && 'text-destructive',
        )}
      >
        <p role="status">{STATUS_TEXT[status]}</p>
        {isChanged ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="pointer-coarse:min-w-11"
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
      </div>
    </SettingsSection>
  )
}
