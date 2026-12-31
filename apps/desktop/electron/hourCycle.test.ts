import { afterEach, expect, test, vi } from 'vitest'

import { readHourCycle } from './hourCycle'

const mac = vi.hoisted(() => ({ locale: 'en-US', forced: '' }))
vi.mock('electron', () => ({
  app: { getSystemLocale: () => mac.locale },
  systemPreferences: { getUserDefault: (key: string) => key === mac.forced },
}))

afterEach(() => {
  Object.assign(mac, { locale: 'en-US', forced: '' })
})

// Value: protects=times that look like all others on this Mac; fails_when=a switch in System Settings or the region is not followed; no_claim=that macOS stores the switch under these names.
test.each([
  ['the region of the United States', 'en-US', '', 'h12'],
  ['the region of Japan', 'ja-JP', '', 'h23'],
  ['an English Mac in Japan', 'en-JP', '', 'h23'],
  ['another calendar', 'en-US@calendar=japanese', '', 'h12'],
  [
    '24-hour time in the United States',
    'en-US',
    'AppleICUForce24HourTime',
    'h23',
  ],
  ['12-hour time in Germany', 'de-DE', 'AppleICUForce12HourTime', 'h12'],
])('%s decides how hours are written', (_what, locale, forced, expected) => {
  // Arrange
  Object.assign(mac, { locale, forced })

  // Act / Assert
  expect(readHourCycle()).toBe(expected)
})
