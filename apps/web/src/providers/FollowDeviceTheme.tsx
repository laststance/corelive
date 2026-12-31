import { readThemeChoice } from '@corelive/live-editor/themes/choice'
import { useTheme } from 'next-themes'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { THEME_STORAGE_KEY } from '@/lib/constants/theme'
import { THEME_FAMILY_IDS } from '@/lib/themes/registry'

const FAMILIES = THEME_FAMILY_IDS.join('|')
/** The same as {@link FollowDeviceTheme}, for the moment before React is there. The page would flash otherwise. */
const BEFORE_FIRST_PAINT = `try{const m=/^(${FAMILIES})-system$/.exec(localStorage.getItem('${THEME_STORAGE_KEY}')||'');if(m)document.documentElement.setAttribute('data-theme',m[1]+(matchMedia('(prefers-color-scheme: dark)').matches?'-dark':'-light'))}catch{}`

/**
 * Lets every palette follow the light or dark setting of the device.
 *
 * next-themes does that for its own `system` only, and writes `harbor-system` into `data-theme` as it is, where no
 * styles match it. This puts `harbor-light` or `harbor-dark` there, before anything is painted, and again
 * when the device changes. {@link ThemeProvider} renders it once, inside the provider: its effect has to
 * listen before the one of next-themes writes.
 * @example <FollowDeviceTheme />
 */
export function FollowDeviceTheme() {
  const { theme } = useTheme()
  useCycleEffect(() => {
    // Only the stored choice tells whether it follows: on a light device "System" and "Light" look the same.
    const { family, mode } = readThemeChoice(theme)
    if (family === 'default' || mode !== 'system') return
    const page = document.documentElement
    const device = window.matchMedia('(prefers-color-scheme: dark)')
    const write = (): void => {
      const wanted = `${family}-${device.matches ? 'dark' : 'light'}`
      if (page.dataset.theme !== wanted) page.dataset.theme = wanted
    }
    const observer = new MutationObserver(write)
    observer.observe(page, { attributeFilter: ['data-theme'] })
    device.addEventListener('change', write)
    write()
    return (): void => {
      observer.disconnect()
      device.removeEventListener('change', write)
    }
  }, [theme])

  return (
    <script
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: BEFORE_FIRST_PAINT }}
    />
  )
}
