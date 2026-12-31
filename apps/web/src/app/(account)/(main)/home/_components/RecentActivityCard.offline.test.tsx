import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { RecentActivityCard } from './RecentActivityCard'

vi.mock('./DailyCompletionsChart', () => {
  throw new Error('ChunkLoadError')
})

// Value: protects=Home when the connection breaks after the page arrived; fails_when=the missing chart takes the card or its day list away; no_claim=how the browser reports a lost file.
test('when the chart cannot be loaded, the card says so and the day list still works', async () => {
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
  expect(
    await screen.findByText(
      'The chart could not be loaded. Reload the page to try again. Every day is in the list below.',
    ),
  ).toBeVisible()
  expect(screen.getByText('Finished lines per day')).toBeVisible()

  // Act
  fireEvent.click(screen.getByRole('button', { name: 'Open day' }))

  // Assert
  expect(window.location.search).toBe('?date=2026-10-01')
})
