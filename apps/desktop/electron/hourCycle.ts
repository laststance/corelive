import { app, systemPreferences } from 'electron'

/**
 * Reads whether the Mac writes "14:05" or "2:05 PM", so that the lists of LiveEditor do the same.
 *
 * Chromium knows the language of the app only. The region, and the switch for 24 hours in System Settings ▸
 * General ▸ Date & Time, are in the settings of the Mac. {@link WindowManager} gives the answer to the page of
 * LiveEditor when it opens.
 * @example windowManager.hourCycle = readHourCycle()
 */
export function readHourCycle(): 'h12' | 'h23' {
  // Only macOS has these settings; a development run elsewhere goes by its language.
  const hasDefaults = typeof systemPreferences.getUserDefault === 'function'
  if (
    hasDefaults &&
    systemPreferences.getUserDefault('AppleICUForce24HourTime', 'boolean')
  )
    return 'h23'
  if (
    hasDefaults &&
    systemPreferences.getUserDefault('AppleICUForce12HourTime', 'boolean')
  )
    return 'h12'
  // With another calendar, macOS says "en-US@calendar=japanese", which is no name of a language.
  const [locale] = app.getSystemLocale().split('@')
  const { hour12 } = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
  }).resolvedOptions()
  return hour12 ? 'h12' : 'h23'
}
