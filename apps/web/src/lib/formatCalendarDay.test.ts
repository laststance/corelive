import { expect, test } from 'vitest'

import { formatCalendarDay } from './formatCalendarDay'

test('dates read as a full month name with the year by default', () => {
  // Act
  const day = formatCalendarDay('2026-12-30')

  // Assert
  expect(day).toBe('December 30, 2026')
})

test('journal headings put the weekday before the same long date', () => {
  // Act
  const day = formatCalendarDay('2026-12-30', 'longWithWeekday')

  // Assert
  expect(day).toBe('Wednesday, December 30, 2026')
})

test('tight spaces show the short month and day only', () => {
  // Act
  const day = formatCalendarDay('2026-01-05', 'short')

  // Assert
  expect(day).toBe('Jan 5')
})
