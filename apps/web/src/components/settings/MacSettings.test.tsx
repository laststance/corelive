import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { useHeatmapData } from '@/hooks/useHeatmapData'

import { MacSettings } from './MacSettings'

vi.mock('@/hooks/useHeatmapData', () => ({ useHeatmapData: vi.fn() }))

/** Answers the section's question about the Mac.
 * @example answerWith({ hasData: true, lastReceivedAt: null }) */
function answerWith(answer: Partial<ReturnType<typeof useHeatmapData>>): void {
  vi.mocked(useHeatmapData).mockReturnValue({
    hasData: false,
    isError: false,
    lastReceivedAt: null,
    ...answer,
  } as ReturnType<typeof useHeatmapData>)
}

// Value: protects=a person learns whether their Mac sends lines; fails_when=a connected Mac is told to connect, or a failed check reads as "not connected"; no_claim=what the server knows.
test.each([
  [
    'a Mac that sent a line',
    { hasData: true, lastReceivedAt: '2026-12-31T06:52:00.000Z' },
    /^Your Mac last sent a line on December 31, 2026, /,
    'Choose Account to see the connection, or to connect this Mac.',
  ],
  [
    'an account that never got a line',
    { hasData: true },
    'No Mac has sent a line to this account yet.',
    'Choose Account and press Connect this Mac to send your finished lines here.',
  ],
  [
    'a check that failed',
    { isError: true },
    'Whether your Mac is connected could not be checked.',
    'Choose Account to see the connection, or to connect this Mac.',
  ],
])('for %s it says what is known and what to do', (_, answer, text, step) => {
  // Arrange
  answerWith(answer)

  // Act
  render(<MacSettings />)

  // Assert
  expect(screen.getByText(text)).toBeVisible()
  expect(screen.getByText(step)).toBeVisible()
})

test('a check that failed can be made again', async () => {
  // Arrange
  const refetch = vi.fn()
  answerWith({ isError: true, refetch })
  const page = render(<MacSettings />)

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
  // A new check forgets the failure of the last one.
  answerWith({ isError: false, isFetching: true, refetch })
  page.rerender(<MacSettings />)

  // Assert
  expect(refetch).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Checking…' })).toHaveFocus()
})
