import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import type { HeatmapDay } from '@/hooks/useHeatmapData'

import { YearInReviewModal } from './YearInReviewModal'

vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: { id: 'qa-owner' } }),
}))
const { search } = vi.hoisted(() => ({ search: { current: '' } }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search.current),
}))
beforeEach(() => {
  search.current = 'force=2026-12-31'
})
afterEach(cleanup)

/** Owns the open state the way the Dashboard does. */
function ReviewHost({ data }: { data: Map<string, HeatmapDay> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Year in review
      </button>
      <YearInReviewModal open={open} onOpenChange={setOpen} dataByDate={data} />
    </>
  )
}

test('year review displays Work six and overall seven without ranking children as separate roots', async () => {
  // Arrange
  const work = { id: 1, name: 'Work', color: 'blue' }
  const data = new Map<string, HeatmapDay>([
    [
      '2026-10-01',
      {
        date: '2026-10-01',
        count: 7,
        categories: [
          { ...work, count: 1, parent: null },
          { id: 2, name: 'CoreLive', color: 'blue', count: 3, parent: work },
          {
            id: 3,
            name: 'Client work',
            color: 'green',
            count: 2,
            parent: work,
          },
          { id: 4, name: 'General', color: 'amber', count: 1, parent: null },
        ],
      },
    ],
  ])
  render(<ReviewHost data={data} />)
  // Act
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Work: 6 entries, show breakdown',
    }),
  )
  // Assert
  expect(screen.getByLabelText('7 completed this year')).toBeVisible()
  expect(screen.getByLabelText('1 days shown up')).toBeVisible()
  expect(screen.queryByText(/streak/i)).not.toBeInTheDocument()
  const breakdown = screen.getByRole('region', { name: 'Work breakdown' })
  expect(within(breakdown).getByText('Directly in Work')).toBeVisible()
  expect(within(breakdown).getByText('CoreLive')).toBeVisible()
  expect(within(breakdown).getByText('3')).toBeVisible()
  expect(within(breakdown).getByText('Client work')).toBeVisible()
  expect(within(breakdown).getByText('2')).toBeVisible()
})

test('closing the review returns focus to the button that opened it', async () => {
  // Arrange — no forced date, so only the button opens the review.
  search.current = ''
  const user = userEvent.setup()
  render(<ReviewHost data={new Map()} />)
  const button = screen.getByRole('button', { name: 'Year in review' })
  await user.click(button)
  expect(
    screen.getByRole('dialog', { name: 'A year of showing up.' }),
  ).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(button).toHaveFocus())
})
