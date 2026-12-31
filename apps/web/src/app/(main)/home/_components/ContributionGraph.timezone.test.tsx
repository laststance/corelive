import { render, screen } from '@testing-library/react'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'

import type { useHeatmapData } from '@/hooks/useHeatmapData'

import { ContributionGraph } from './ContributionGraph'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('./DayDetailDialog', () => ({ DayDetailDialog: () => null }))

const zone = process.env.TZ
beforeAll(() => {
  // In Chile the clocks change at midnight: September 3, 2023 began at 01:00.
  process.env.TZ = 'America/Santiago'
  // The test DOM has no layout, and the library draws one column per 14px of width.
  Object.defineProperty(SVGElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1100,
  })
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
  Reflect.deleteProperty(SVGElement.prototype, 'clientWidth')
})

// Value: protects=today's cell; fails_when=the first week starts on a day without a midnight, so every later cell is an hour late and the last one is dropped; no_claim=how the server cuts days in that zone.
test('today is in the grid also when the clocks changed at midnight in its first week', () => {
  // Arrange
  const today = { date: '2024-09-01', count: 2, categories: [] }

  // Act
  render(
    <ContributionGraph
      activity={
        {
          heatmapValues: [{ date: '2024/09/01', count: 2 }],
          dataByDate: new Map([[today.date, today]]),
          total: 2,
          hasData: true,
          throughDate: '2024-09-01',
          isCurrentDay: true,
        } as unknown as ReturnType<typeof useHeatmapData>
      }
    />,
  )

  // Assert
  expect(new Date('2023-09-03T00:00:00').getHours()).toBe(1)
  expect(
    screen.getByLabelText('September 1, 2024, 2 things done'),
  ).toHaveAttribute('tabindex', '0')
  expect(document.querySelectorAll('[data-day]')).toHaveLength(365)
})
