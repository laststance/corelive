import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'

import { RecentActivityCard } from './RecentActivityCard'

/** The chart's file arrives when the test says so. */
const file = vi.hoisted(() => Promise.withResolvers<void>())
vi.mock('./DailyCompletionsChart', async (importOriginal) => {
  await file.promise
  return importOriginal()
})

// Read from disk before the test, so that only the test decides when the chart arrives.
beforeAll(async () => vi.importActual('./DailyCompletionsChart'))

// Value: protects=Home while the chart's file is still loading; fails_when=the day list waits for the chart, or its place is missing and the page jumps; no_claim=the real height, which the check in Chromium covers.
test('before the chart is loaded its caption and the day list are there', async () => {
  // Arrange / Act
  render(
    <RecentActivityCard
      throughDate="2026-10-01"
      dataByDate={
        new Map([
          ['2026-09-30', { date: '2026-09-30', count: 2, categories: [] }],
        ])
      }
    />,
  )

  // Assert
  expect(screen.getByText('Finished lines per day')).toBeVisible()
  expect(screen.queryByTestId('daily-completions-chart')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open day' }))
  expect(window.location.search).toBe('?date=2026-10-01')

  // Act
  file.resolve()

  // Assert
  expect(await screen.findByTestId('daily-completions-chart')).toBeVisible()
  expect(screen.getAllByText('Finished lines per day')).toHaveLength(1)
})
