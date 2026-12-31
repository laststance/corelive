import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import type { DayDetailTask } from '@/server/schemas/completed'

import { collectLines } from './collectLines'
import { formatLinesAsText } from './formatLinesAsText'
import { LineExport } from './LineExport'

const journal = vi.hoisted(() => vi.fn())
vi.mock('@/lib/orpc/client-query', () => ({
  orpc: {
    completed: {
      journal: {
        queryOptions: ({ input }: { input: { offset: number } }) => ({
          queryKey: ['journal', input],
          queryFn: async () => journal(input),
        }),
      },
    },
  },
}))

/** A finished line at a local time, so the expected text is the same in every time zone.
 * @example createLine(1, 'Buy milk', new Date(2026, 11, 31, 15, 50)) */
const createLine = (
  id: number,
  title: string,
  completedAt: Date,
  category: DayDetailTask['category'] = null,
): DayDetailTask => ({ source: 'completed', id, title, completedAt, category })

afterEach(() => {
  vi.restoreAllMocks()
  journal.mockReset()
})

// Value: protects=the file has every line with its own words, day and category; fails_when=a line, a category or a character is missing; no_claim=how an editor shows it.
test('the text file lists every line below its day, newest first', () => {
  // Arrange
  const home = { id: 2, name: 'Garden', color: 'green', parent: null }

  // Act
  const text = formatLinesAsText([
    createLine(1, 'Buy milk', new Date(2026, 11, 31, 15, 50), home),
    createLine(2, '英語の記事を読む 📖', new Date(2026, 11, 31, 9, 5)),
    createLine(3, 'Call Mika', new Date(2026, 11, 30, 18, 0)),
  ])

  // Assert
  expect(
    text.split('\n').map((line) => line.replace(/^ +\S+(?: [AP]M)? +/, '- ')),
  ).toEqual([
    'Thursday, December 31, 2026',
    '- Buy milk  (Garden)',
    '- 英語の記事を読む 📖',
    '',
    'Wednesday, December 30, 2026',
    '- Call Mika',
    '',
  ])
})

// Value: protects=an account with more lines than one answer loses none in the file; fails_when=only the first page is saved; no_claim=lines that arrive while the file is made.
test('Download as text collects every page and says how many lines are in the file', async () => {
  // Arrange
  journal.mockImplementation(async ({ offset }: { offset: number }) =>
    offset === 0
      ? {
          entries: [createLine(1, 'Newer', new Date(2026, 11, 31, 10))],
          total: 2,
          hasMore: true,
          nextOffset: 100,
        }
      : {
          entries: [createLine(2, 'Older', new Date(2026, 11, 30, 10))],
          total: 2,
          hasMore: false,
        },
  )
  const saved: Blob[] = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    if (blob instanceof Blob) saved.push(blob)
    return 'blob:lines'
  })
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => undefined)
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LineExport />
    </QueryClientProvider>,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Download as text' }))

  // Assert
  expect(
    await screen.findByText('2 finished lines are in your downloads.'),
  ).toBeVisible()
  expect(click).toHaveBeenCalledTimes(1)
  const text = await saved[0]!.text()
  expect(text).toContain('Newer')
  expect(text).toContain('Older')
})

test('a file that cannot be made says so and can be tried again', async () => {
  // Arrange
  journal.mockRejectedValue(new Error('offline'))
  const user = userEvent.setup()
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <LineExport />
    </QueryClientProvider>,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Download as text' }))

  // Assert
  expect(
    await screen.findByText(
      'The file could not be made. Nothing was changed. Try again.',
    ),
  ).toBeVisible()
  expect(
    screen.getByRole('button', { name: 'Download as text' }),
  ).toHaveAttribute('aria-disabled', 'false')
})

// Value: protects=no line is missing or double when a Mac changes the journal during the download; fails_when=pages are asked for by number; no_claim=a line that is undone after its page was read, which stays in the file.
test('a line undone during the download moves no other line out of the file', async () => {
  // Arrange: 101 lines, one minute apart, newest first.
  let journalLines = Array.from({ length: 101 }, (_, index) =>
    createLine(
      101 - index,
      `Line ${101 - index}`,
      new Date(2026, 11, 31, 20, -index),
    ),
  )
  const fetchPage = async ({
    limit,
    offset,
    completedBefore,
  }: {
    limit: number
    offset: number
    completedBefore?: Date
  }) => {
    const found = journalLines.filter(
      ({ completedAt }) => !completedBefore || completedAt < completedBefore,
    )
    const entries = found.slice(offset, offset + limit)
    // The newest line is undone on a Mac right after the first answer.
    journalLines = journalLines.filter(({ id }) => id !== 101)
    return {
      entries,
      total: found.length,
      hasMore: offset + limit < found.length,
    }
  }

  // Act
  const lines = await collectLines(fetchPage, vi.fn())

  // Assert
  expect(lines).toHaveLength(101)
  expect(lines.at(-1)?.title).toBe('Line 1')
})

test('more lines from one moment than fit into a page are all in the file', async () => {
  // Arrange: an import gave 250 lines the same time.
  const moment = new Date(2026, 11, 31, 20)
  const imported = Array.from({ length: 250 }, (_, index) =>
    createLine(index + 1, `Line ${index + 1}`, moment),
  )

  // Act
  const lines = await collectLines(
    async ({ limit, offset }) => ({
      entries: imported.slice(offset, offset + limit),
      total: 250,
      hasMore: offset + limit < 250,
    }),
    vi.fn(),
  )

  // Assert
  expect(lines).toHaveLength(250)
})

test('a line undone among many from one moment moves no other line out of the file', async () => {
  // Arrange: 101 lines with one time; the first one is undone after the second answer.
  const moment = new Date(2026, 11, 31, 20)
  let imported = Array.from({ length: 101 }, (_, index) =>
    createLine(index + 1, `Line ${index + 1}`, moment),
  )
  let answers = 0

  // Act
  const lines = await collectLines(async ({ limit, offset }) => {
    answers += 1
    const page = {
      entries: imported.slice(offset, offset + limit),
      total: imported.length,
      hasMore: offset + limit < imported.length,
    }
    if (answers === 2) imported = imported.slice(1)
    return page
  }, vi.fn())

  // Assert
  expect(lines.map(({ title }) => title)).toContain('Line 101')
})

test('a file that is cancelled is not saved, and the next one is', async () => {
  // Arrange
  const answers: (() => void)[] = []
  journal.mockImplementation(
    async () =>
      new Promise((resolve) => {
        answers.push(() =>
          resolve({
            entries: [createLine(1, 'Newer', new Date(2026, 11, 31, 10))],
            total: 1,
            hasMore: false,
          }),
        )
      }),
  )
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:lines')
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => undefined)
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LineExport />
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'Download as text' }))

  // Act
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Download as text' })).toHaveFocus()
  answers[0]?.()

  // Assert
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  expect(click).not.toHaveBeenCalled()

  // Act
  await user.click(screen.getByRole('button', { name: 'Download as text' }))
  answers.at(-1)?.()

  // Assert
  expect(
    await screen.findByText('1 finished line is in your downloads.'),
  ).toBeVisible()
  expect(click).toHaveBeenCalledTimes(1)
})

test('without a connection the download says that it is the connection', async () => {
  // Arrange
  journal.mockRejectedValue(new Error('offline'))
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LineExport />
    </QueryClientProvider>,
  )

  // Act
  await user.click(screen.getByRole('button', { name: 'Download as text' }))

  // Assert
  expect(
    await screen.findByText(
      'You are offline, so there is no file. Nothing was changed. Try again when you are back online.',
    ),
  ).toBeVisible()
})
