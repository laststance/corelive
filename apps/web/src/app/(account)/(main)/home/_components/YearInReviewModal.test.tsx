import { exportYearAsImage } from '@corelive/live-editor/activity-card'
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

vi.mock('@corelive/live-editor/activity-card', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  exportYearAsImage: vi.fn(),
}))
vi.mock('@/lib/logger', () => ({ log: { error: vi.fn(), warn: vi.fn() } }))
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
      name: 'Work: 6 finished lines, show breakdown',
    }),
  )
  // Assert
  expect(screen.getByLabelText('7 finished lines in 2026')).toBeVisible()
  expect(screen.getByLabelText('1 day with a finished line')).toBeVisible()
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
    screen.getByRole('dialog', { name: /^Your year \d{4}$/ }),
  ).toBeVisible()

  // Act
  await user.keyboard('{Escape}')

  // Assert
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(button).toHaveFocus())
})

// Value: protects=a link lands on what it promises; fails_when=the yearly review covers today, the journal or the day that a link asked for; no_claim=how December offers it, which the last test has.
test.each([
  ['the journal', '/home#journal'],
  ['one day', '/home?date=2026-12-30'],
  ['the Dashboard', '/home'],
])(
  'in December, a link to %s does not open the review by itself',
  async (_, address) => {
    // Arrange: 31 days with a line, on December 31.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 20) })
    window.localStorage.clear()
    window.history.replaceState(null, '', address)
    search.current = window.location.search.slice(1)
    const data = new Map<string, HeatmapDay>(
      Array.from({ length: 31 }, (_day, index) => {
        const date = `2026-12-${String(index + 1).padStart(2, '0')}`
        return [date, { date, count: 1, categories: [] }]
      }),
    )

    // Act
    render(<ReviewHost data={data} />)

    // Assert
    expect(screen.queryByRole('dialog', { name: 'Your year 2026' })).toBeNull()
    window.history.replaceState(null, '', '/')
    window.localStorage.clear()
    vi.useRealTimers()
  },
)

// Value: protects=a person can keep a picture of the year; fails_when=the picture has other sums than the dialog, or a failure is silent; no_claim=how the PNG looks, which QA checks.
test('Save as image saves the sums of the year, and says so when it cannot', async () => {
  // Arrange
  vi.mocked(exportYearAsImage)
    .mockRejectedValueOnce(new Error('no canvas'))
    .mockResolvedValueOnce('data:image/png;base64,abc=')
  const files: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push(this.download)
  })
  const day: HeatmapDay = { date: '2026-01-02', count: 3, categories: [] }
  render(<ReviewHost data={new Map([[day.date, day]])} />)
  const button = await screen.findByRole('button', { name: 'Save as image' })

  // Act
  await userEvent.click(button)

  // Assert
  expect(
    await screen.findByText(
      'The image could not be made. Press the button again.',
    ),
  ).toBeVisible()

  // Act
  await userEvent.click(button)

  // Assert
  expect(await screen.findByText('Saved to your downloads.')).toBeVisible()
  expect(files).toEqual(['corelive-2026.png'])
  expect(exportYearAsImage).toHaveBeenLastCalledWith(
    expect.objectContaining({
      year: 2026,
      totalCompleted: 3,
      activeDays: 1,
    }),
  )
})

// Value: protects=a year that could not load says so and can be asked for again; fails_when=dashes stay on screen without an end; no_claim=which request failed.
test('a year that could not load offers a new try and shows no sums', async () => {
  // Arrange
  const onRetry = vi.fn()
  render(
    <YearInReviewModal
      open
      onOpenChange={vi.fn()}
      dataByDate={new Map()}
      isLoading
      onRetry={onRetry}
    />,
  )

  // Act
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

  // Assert
  expect(onRetry).toHaveBeenCalledTimes(1)
  expect(screen.getByText(/^Your year could not load\./)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save as image' })).toBeNull()
})

// Value: protects=the review never covers something that is open; fails_when=a line that syncs on a December day opens it over that day; no_claim=dialogs of other origins.
test('the review does not open by itself over an open day', () => {
  // Arrange
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 20) })
  window.localStorage.clear()
  window.history.replaceState(null, '', '/home')
  search.current = ''
  const data = new Map<string, HeatmapDay>(
    Array.from({ length: 31 }, (_day, index) => {
      const date = `2026-12-${String(index + 1).padStart(2, '0')}`
      return [date, { date, count: 1, categories: [] }]
    }),
  )

  // Act
  render(
    <>
      <div role="dialog" aria-label="December 30, 2026" />
      <ReviewHost data={data} />
    </>,
  )

  // Assert
  expect(screen.queryByRole('dialog', { name: 'Your year 2026' })).toBeNull()
  vi.useRealTimers()
})

// Value: protects=a review that was read and closed stays closed; fails_when=the next synced line opens it again; no_claim=other browsers, which keep their own note.
test('a review opened by hand does not come back by itself after it is closed', async () => {
  // Arrange: December 31, and the person opens the review before it could open by itself.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 20) })
  window.localStorage.clear()
  window.history.replaceState(null, '', '/home')
  search.current = ''
  const createDays = (count: number): Map<string, HeatmapDay> =>
    new Map(
      Array.from({ length: count }, (_day, index) => {
        const date = `2026-12-${String(index + 1).padStart(2, '0')}`
        return [date, { date, count: 1, categories: [] }]
      }),
    )
  const { rerender } = render(<ReviewHost data={createDays(3)} />)
  fireEvent.click(screen.getByRole('button', { name: 'Year in review' }))

  // Act: enough days arrive while it is open, then more after it was closed.
  rerender(<ReviewHost data={createDays(30)} />)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  rerender(<ReviewHost data={createDays(31)} />)

  // Assert
  expect(screen.queryByRole('dialog', { name: 'Your year 2026' })).toBeNull()
  window.localStorage.clear()
  vi.useRealTimers()
})

// Value: protects=December offers the year and never pushes it; fails_when=the review opens by itself, or the offer comes back after the review was read; no_claim=the sentence beside the button, which the Dashboard has.
test('in December a year that nobody has read is offered, and not any more after it was opened', () => {
  // Arrange
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 20) })
  window.localStorage.clear()
  search.current = ''
  const data = new Map<string, HeatmapDay>(
    Array.from({ length: 31 }, (_day, index) => {
      const date = `2026-12-${String(index + 1).padStart(2, '0')}`
      return [date, { date, count: 1, categories: [] }]
    }),
  )
  const onReady = vi.fn()
  const show = (open: boolean) => (
    <YearInReviewModal
      open={open}
      onOpenChange={vi.fn()}
      onReady={onReady}
      dataByDate={new Map(data)}
    />
  )

  // Act
  const { rerender } = render(show(false))

  // Assert
  expect(onReady).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog', { name: 'Your year 2026' })).toBeNull()

  // Act
  rerender(show(true))
  expect(screen.getByRole('dialog', { name: 'Your year 2026' })).toBeVisible()
  rerender(show(false))

  // Assert
  expect(onReady).toHaveBeenCalledTimes(1)
  window.localStorage.clear()
  vi.useRealTimers()
})
