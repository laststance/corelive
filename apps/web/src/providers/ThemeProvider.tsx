'use client'

import { ThemeProvider as NextThemesProvider } from 'next-themes'
import type { ThemeProviderProps as NextThemesProviderProps } from 'next-themes'
import type React from 'react'

import { THEME_STORAGE_KEY } from '@/lib/constants/theme'
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_IDS,
  THEME_REGISTRY,
} from '@/lib/themes/registry'
import type { ThemeId } from '@/lib/themes/registry'

import { FollowDeviceTheme } from './FollowDeviceTheme'
import { ThemeAllowlistGuard } from './ThemeAllowlistGuard'
import { ThemeTransition } from './ThemeTransition'

/**
 * Available theme ids, sourced from the theme registry (the single source of
 * truth). To add a theme, add a seed to `src/lib/themes/registry.ts` — never
 * here and never directly in globals.css.
 */
export const THEMES = THEME_IDS

/**
 * Theme display metadata for picker UI, derived from the registry so it never
 * drifts from the source of truth and automatically includes new families.
 * Key = theme id, value = display properties.
 * The assertion is required because `Object.fromEntries` cannot express a
 * literal-keyed Record; the keys come straight from THEME_IDS, so it is exact.
 */
export const THEME_META = Object.fromEntries(
  THEME_IDS.map((id) => [
    id,
    { name: THEME_REGISTRY[id].name, preview: THEME_REGISTRY[id].preview },
  ]),
) as Record<ThemeId, { name: string; preview: string }>

interface ThemeProviderProps extends Omit<NextThemesProviderProps, 'themes'> {
  children: React.ReactNode
}

/**
 * Theme provider for the application.
 * Wraps next-themes with CoreLive theme configuration.
 * @param children - Child components
 * @returns Provider component
 */
export const ThemeProvider = function ThemeProvider({
  children,
  ...props
}: ThemeProviderProps) {
  const themes = [...THEMES]

  return (
    <NextThemesProvider
      attribute="data-theme"
      // Nothing stored → follow the OS (Default light/dark), never a fixed id.
      defaultTheme={DEFAULT_THEME_PREFERENCE}
      enableSystem
      enableColorScheme={false}
      disableTransitionOnChange={false}
      themes={themes}
      storageKey={THEME_STORAGE_KEY}
      {...props}
    >
      {/* Self-heals a stale/legacy/tampered persisted theme to its normalized
           value (next-themes does not validate its own localStorage value). */}
      <ThemeAllowlistGuard />
      {/* next-themes follows the device for Default only; this does it for every palette. */}
      <FollowDeviceTheme />
      {/* Crossfades the whole UI during a theme switch by toggling a transient
           class on <html>, without animating every hover/focus interaction. */}
      <ThemeTransition />
      {children}
    </NextThemesProvider>
  )
}
