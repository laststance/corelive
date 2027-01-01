import { applyThemeAttribute } from '@corelive/live-editor/theme-transition'
import { resolveTheme } from '@corelive/live-editor/themes/choice'
import { useLayoutEffect } from 'react'

/**
 * Applies the cached theme preference locally. The raw workspace value goes
 * through {@link resolveTheme} (legacy `default-*` aliases and unknown
 * values included), and a palette that follows the Mac does so without a network request.
 * Mounted once by the bundled editor and the bundled Settings window; re-runs when the stored theme changes.
 * @param theme - Raw workspace theme preference, or {@link DEFAULT_THEME_PREFERENCE} before the workspace is ready.
 * @example useEditorTheme(preferences.theme)
 */
export function useEditorTheme(theme: string): void {
  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void =>
      applyThemeAttribute(resolveTheme(theme, media.matches))
    apply()
    media.addEventListener('change', apply)
    return (): void => media.removeEventListener('change', apply)
  }, [theme])
}
