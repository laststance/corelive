import { expect, test } from 'vitest'

import { formatCalendarDay } from './formatCalendarDay'

test('dates read as a full month name with the year by default', () => {
  expect(formatCalendarDay('2026-12-30')).toBe('December 30, 2026')
})

test('journal headings put the weekday before the same long date', () => {
  expect(formatCalendarDay('2026-12-30', 'longWithWeekday')).toBe(
    'Wednesday, December 30, 2026',
  )
})

test('tight spaces show the short month and day only', () => {
  expect(formatCalendarDay('2026-01-05', 'short')).toBe('Jan 5')
})
