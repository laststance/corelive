import { ORPCError, os } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { SidebarProvider } from '@/components/ui/sidebar'
import { orpc } from '@/lib/orpc/client-query'
import { toLocalDayKey } from '@/lib/toLocalDayKey'
import type { CategoryWithCount } from '@/server/schemas/category'
import {
  CompletedJournalInputSchema,
  DayDetailInputSchema,
  type DayDetailTask,
} from '@/server/schemas/completed'

import { ExpView } from './ExpView'

vi.mock('@/hooks/useClerkQueryReady', () => ({
  useClerkQueryReady: () => true,
}))
vi.mock(
  'next/navigation',
  async () => import('../../../../../scripts/qa-dashboard/navigation'),
)

// Value: protects=the numbers and lists of EXP+ and the ways to change a category; fails_when=a total, today, a line
// or a way back is wrong or missing; no_claim=the sums of the real server (gatherExp.numbers.test.ts) and the look.

type Line = { id: number; categoryId: number; title: string; at: Date }

/** What the made-up server knows. A test changes it like a Mac or another tab would. */
const server = {
  categories: [] as CategoryWithCount[],
  lines: [] as Line[],
  isTodayFailing: false,
  isListFailing: false,
  isJournalFailing: false,
  /** Runs before the next page of a list is answered. */
  beforeNextPage: null as (() => void) | null,
}

/** A category as the server stores it; its number also orders it. */
function makeCategory(
  id: number,
  name: string,
  parentId: number | null = null,
): CategoryWithCount {
  const createdAt = new Date(Date.UTC(2026, 0, id))
  return {
    id,
    name,
    color: 'blue',
    parentId,
    isDefault: id === 1,
    userId: 1,
    completionCount: 0,
    recordCount: 0,
    _count: { todos: 0 },
    createdAt,
    updatedAt: createdAt,
  }
}

/** Finishes lines in a category, the first one being the newest. */
function finish(categoryId: number, at: string, ...titles: string[]): void {
  for (const title of titles)
    server.lines.push({
      id: server.lines.length + 1,
      categoryId,
      title,
      at: new Date(at),
    })
}

/** The line with its category, as the server answers. */
function describeLine({ id, title, at, categoryId }: Line): DayDetailTask {
  const category = server.categories.find((known) => known.id === categoryId)!
  const parent = server.categories.find(({ id }) => id === category.parentId)
  return {
    source: 'completed',
    id,
    title,
    completedAt: at,
    category: { ...category, parent: parent ?? null },
  }
}

const router = {
  category: {
    list: os.handler(() => {
      if (server.isListFailing) throw new ORPCError('INTERNAL_SERVER_ERROR')
      return {
        categories: server.categories.map((category) => ({
          ...category,
          completionCount: server.lines.filter(
            ({ categoryId }) => categoryId === category.id,
          ).length,
        })),
      }
    }),
    create: os
      .input(z.looseObject({ name: z.string() }))
      .handler(({ input }) => {
        const created = makeCategory(server.categories.length + 1, input.name)
        server.categories.push(created)
        return created
      }),
    update: os
      .input(z.object({ id: z.number(), data: z.object({ name: z.string() }) }))
      .handler(({ input }) => {
        const category = server.categories.find(({ id }) => id === input.id)!
        category.name = input.data.name
        return category
      }),
    delete: os
      .input(z.object({ id: z.number(), targetCategoryId: z.number() }))
      .handler(({ input }) => {
        const deleted = server.categories.find(({ id }) => id === input.id)!
        const moved = server.lines.filter(
          ({ categoryId }) => categoryId === input.id,
        )
        for (const line of moved) line.categoryId = input.targetCategoryId
        server.categories = server.categories.filter(
          ({ id }) => id !== input.id,
        )
        return {
          success: true,
          movedToCategoryId: input.targetCategoryId,
          promotedCategoryIds: [],
          deleted: {
            receiptId: 1,
            id: deleted.id,
            name: deleted.name,
            color: deleted.color,
            parentId: deleted.parentId,
            createdAt: deleted.createdAt,
            destinationId: input.targetCategoryId,
            childIds: [],
            skillIds: [],
            todoIds: [],
            lines: moved.map(({ id }) => [id, null]),
            lineCount: moved.length,
          },
        }
      }),
  },
  completed: {
    dayDetail: os.input(DayDetailInputSchema).handler(({ input }) => {
      if (server.isTodayFailing) throw new ORPCError('INTERNAL_SERVER_ERROR')
      const tasks = server.lines
        .filter(
          ({ at }) => toLocalDayKey(at, input.timezone ?? null) === input.date,
        )
        .map(describeLine)
      const ids = [...new Set(tasks.map(({ category }) => category!.id))]
      return {
        date: input.date,
        count: tasks.length,
        tasks,
        categories: ids.map((id) => {
          const inside = tasks.filter(({ category }) => category?.id === id)
          return { ...inside[0]!.category!, count: inside.length }
        }),
      }
    }),
    journal: os.input(CompletedJournalInputSchema).handler(({ input }) => {
      if (server.isJournalFailing) throw new ORPCError('INTERNAL_SERVER_ERROR')
      if (input.offset > 0 || input.completedBefore) {
        const change = server.beforeNextPage
        server.beforeNextPage = null
        change?.()
      }
      const lines = server.lines
        .filter(({ categoryId }) => {
          const { parentId } = server.categories.find(
            ({ id }) => id === categoryId,
          )!
          return (
            categoryId === input.categoryId || parentId === input.categoryId
          )
        })
        .filter(
          ({ at }) => !input.completedBefore || at < input.completedBefore,
        )
        .sort((left, right) => right.at.getTime() - left.at.getTime())
      const end = input.offset + input.limit
      return {
        entries: lines.slice(input.offset, end).map(describeLine),
        total: lines.length,
        hasMore: end < lines.length,
        nextOffset: end < lines.length ? end : undefined,
      }
    }),
  },
}

/** Opens the page and waits for its numbers. The closed sidebar lets the page itself say the news about a category. */
async function openPage(): Promise<{ client: QueryClient }> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider defaultOpen={false}>
        <ExpView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await screen.findByRole('list', { name: 'Categories' })
  return { client }
}

/** Holds every answer back, like a slow network.
 * @returns Lets them go.
 */
function holdAnswers(): () => void {
  let release = (): void => undefined
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const answer = window.fetch
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      await held
      return answer(input, init)
    },
  )
  return release
}

/** Gives the window the room that the lines need beside a category, or takes it; without it they open in a dialog. */
function setRoomBeside(hasRoom: boolean): void {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: hasRoom && media.includes('min-width: 1024px'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

/** The words of the lines in the open list, in order. */
function readLines(): (string | null)[] {
  return [...document.querySelectorAll('[data-line] [data-line-text]')].map(
    ({ textContent }) => textContent,
  )
}

/** The names of all circles, in order, as a screen reader says them. */
function readCircles(): (string | null)[] {
  return within(screen.getByRole('list', { name: 'Categories' }))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'))
}

beforeEach(() => {
  window.history.replaceState(null, '', '/exp')
  vi.setSystemTime(new Date('2026-12-30T12:00:00'))
  server.categories = [
    makeCategory(1, 'General'),
    makeCategory(2, 'Work'),
    makeCategory(3, 'Client site', 2),
  ]
  server.lines = []
  server.isTodayFailing = false
  server.isListFailing = false
  server.isJournalFailing = false
  server.beforeNextPage = null
  finish(3, '2026-12-30T09:00:00', 'Fix the menu', 'Test the form')
  finish(2, '2026-12-30T08:00:00', 'Plan the week')
  finish(2, '2026-12-28T10:00:00', 'Answer the mails')
  finish(1, '2026-12-29T23:59:00', 'Call the bank')
  const handler = new RPCHandler(router)
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const { response } = await handler.handle(new Request(input, init), {
        prefix: '/api/orpc',
      })
      return response ?? new Response('Not found', { status: 404 })
    },
  )
})

afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('each category shows its total with its subcategories, and what today added to it', async () => {
  // Act
  await openPage()

  // Assert
  expect(await screen.findByText('3 finished lines today')).toBeVisible()
  expect(readCircles()).toEqual([
    'General, 1 finished line',
    'Work, 4 finished lines, 3 today',
    'Work / Client site, 2 finished lines, 2 today',
  ])
  expect(screen.queryByText(/\+0/)).not.toBeInTheDocument()
})

test('on a day without a line, the totals stay and nothing says zero', async () => {
  // Arrange
  vi.setSystemTime(new Date('2026-12-31T12:00:00'))

  // Act
  await openPage()

  // Assert
  expect(
    await screen.findByText('No finished line from today yet.'),
  ).toBeVisible()
  expect(readCircles()).toEqual([
    'General, 1 finished line',
    'Work, 4 finished lines',
    'Work / Client site, 2 finished lines',
  ])
  expect(screen.queryByText(/\+\d+ today/)).not.toBeInTheDocument()
})

test('at midnight what today added goes away by itself', async () => {
  // Arrange
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-30T23:59:50'))
  await openPage()
  await screen.findByText('3 finished lines today')

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(11_000))

  // Assert
  expect(
    await screen.findByText('No finished line from today yet.'),
  ).toBeVisible()
  expect(readCircles()).toContain('Work, 4 finished lines')
})

test('a line that a Mac sends shows up within 15 seconds', async () => {
  // Arrange
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-30T12:00:00'))
  await openPage()
  await screen.findByText('3 finished lines today')
  finish(1, '2026-12-30T12:00:01', 'Send the package')

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(15_000))

  // Assert
  expect(await screen.findByText('4 finished lines today')).toBeVisible()
  expect(readCircles()).toContain('General, 2 finished lines, 1 today')
})

test('an older line that a Mac gives other words gets them in the open list within 15 seconds', async () => {
  // Arrange: the clock runs by itself, and the test moves it on.
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-30T12:00:00'))
  await openPage()
  fireEvent.click(await screen.findByRole('button', { name: /^Work, / }))
  await screen.findByText('Answer the mails')
  server.lines.find(({ title }) => title === 'Answer the mails')!.title =
    'Answer the letters'

  // Act
  await act(async () => vi.advanceTimersByTimeAsync(15_000))

  // Assert
  expect(await screen.findByText('Answer the letters')).toBeVisible()
  expect(screen.queryByText('Answer the mails')).not.toBeInTheDocument()
})

test('when today cannot load, the totals stay, and Retry today brings it', async () => {
  // Arrange
  server.isTodayFailing = true
  const user = userEvent.setup()
  await openPage()
  const retry = await screen.findByRole('button', { name: 'Retry today' })
  expect(
    screen.getByText('What today added could not load. The totals are right.'),
  ).toBeVisible()
  expect(readCircles()).toContain('Work, 4 finished lines')

  // Act
  server.isTodayFailing = false
  await user.click(retry)

  // Assert
  const today = await screen.findByText('3 finished lines today')
  expect(today).toBeVisible()
  expect(readCircles()).toContain('Work, 4 finished lines, 3 today')
  // The button is gone, and the keyboard goes on at what took its place.
  await vi.waitFor(() => expect(today.closest('p')).toHaveFocus())
})

test('when the totals cannot refresh either, the page does not say that they are right', async () => {
  // Arrange
  server.isTodayFailing = true
  const { client } = await openPage()
  await screen.findByText(
    'What today added could not load. The totals are right.',
  )

  // Act
  server.isListFailing = true
  await act(async () => client.invalidateQueries())

  // Assert
  expect(
    await screen.findByText('What today added could not load.'),
  ).toBeVisible()
  expect(screen.queryByText(/The totals are right/)).not.toBeInTheDocument()
})

test('while today is asked for again, the page still says what is missing', async () => {
  // Arrange
  server.isTodayFailing = true
  const user = userEvent.setup()
  const { client } = await openPage()
  const retry = await screen.findByRole('button', { name: 'Retry today' })
  const answer = holdAnswers()

  // Act
  await user.click(retry)

  // Assert
  expect(await screen.findByRole('button', { name: 'Retrying…' })).toHaveFocus()
  expect(
    screen.getByText('What today added could not load. The totals are right.'),
  ).toBeVisible()

  // Act: the next answer is no better, and the page asks again by itself.
  answer()
  expect(
    await screen.findByText(
      /^What today added could not load\. The totals are right\. Last try: /,
    ),
  ).toBeVisible()
  void client.invalidateQueries()

  // Assert
  expect(screen.getByText(/^What today added could not load\./)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Retry today' })).toHaveFocus()
})

test('when nothing can load, the page says so and can try again', async () => {
  // Arrange
  server.isListFailing = true
  const user = userEvent.setup()
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <SidebarProvider defaultOpen={false}>
        <ExpView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  expect(
    await screen.findByText(/CoreLive had a problem\. It is not your/),
  ).toBeVisible()

  // Act
  server.isListFailing = false
  await user.click(screen.getByRole('button', { name: 'Retry EXP+' }))

  // Assert
  expect(await screen.findByText('3 finished lines today')).toBeVisible()
})

test('when Retry brings the categories but not today, the keyboard goes on at what is still missing', async () => {
  // Arrange
  server.isListFailing = true
  server.isTodayFailing = true
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider defaultOpen={false}>
        <ExpView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  const retry = await screen.findByRole('button', { name: 'Retry EXP+' })
  server.isListFailing = false

  // Act
  await user.click(retry)

  // Assert
  const missing = await screen.findByText(/^What today added could not load\./)
  await vi.waitFor(() =>
    expect(missing.contains(document.activeElement)).toBe(true),
  )
})

test('without a connection the last numbers stay, and the page says that they are the last', async () => {
  // Arrange
  const { client } = await openPage()
  await screen.findByText('3 finished lines today')

  // Act
  await act(async () => {
    onlineManager.setOnline(false)
    void client.invalidateQueries()
  })

  // Assert
  expect(
    await screen.findByText(
      'You are offline. These are the last loaded numbers.',
    ),
  ).toBeVisible()
  expect(readCircles()).toContain('Work, 4 finished lines, 3 today')
})

test('the sum of the day opens its lines on the page, in their own words', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()

  // Act
  await user.click(
    await screen.findByRole('button', { name: '3 finished lines today' }),
  )

  // Assert
  const day = await screen.findByRole('dialog', { name: 'good day' })
  expect(day).toHaveTextContent('Wednesday, December 30, 2026')
  expect(await within(day).findByText('Fix the menu')).toBeVisible()
  expect(within(day).getByText('Test the form')).toBeVisible()
  expect(within(day).getByText('Plan the week')).toBeVisible()
  expect(within(day).queryByText('Call the bank')).not.toBeInTheDocument()

  // Act: here is only today, so the keys for other days stay with the browser.
  const isLeftToBrowser = fireEvent.keyDown(document.body, { key: 'ArrowLeft' })

  // Assert
  expect(isLeftToBrowser).toBe(true)
  expect(day).toHaveTextContent('Wednesday, December 30, 2026')
})

test('the sum of the day says as many lines as it opens, also when a Mac has just sent one', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  finish(1, '2026-12-30T09:00:00', 'Call the bank')
  const { client } = await openPage()
  await screen.findByText('1 finished line today')
  finish(1, '2026-12-30T10:00:00', 'Pay the bill')

  // Act: today is read again a moment before the categories.
  await act(async () =>
    client.invalidateQueries({ queryKey: orpc.completed.dayDetail.key() }),
  )
  const sum = await screen.findByRole('button', {
    name: '2 finished lines today',
  })
  // The circle waits for the categories, so today is never more than the total.
  expect(readCircles()[0]).toBe('General, 1 finished line, 1 today')
  await user.click(sum)

  // Assert
  const day = await screen.findByRole('dialog', { name: 'good day' })
  expect(within(day).getByText('Call the bank')).toBeVisible()
  expect(within(day).getByText('Pay the bill')).toBeVisible()
})

test('a new account reads how the first line gets here', async () => {
  // Arrange
  server.categories = [makeCategory(1, 'General')]
  server.lines = []

  // Act
  await openPage()

  // Assert
  expect(await screen.findByText(/Nothing is finished yet\./)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
    'href',
    '/home',
  )
  expect(readCircles()).toEqual(['General, 0 finished lines'])
})

test('a press on a category opens its lines under their days, newest first', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await screen.findByText('3 finished lines today')

  // Act
  await user.click(screen.getByRole('button', { name: /^Work, / }))

  // Assert
  const list = await screen.findByRole('region', {
    name: 'Finished lines in Work',
  })
  expect(
    within(list)
      .getAllByRole('heading', { level: 3 })
      .map(({ textContent }) => textContent),
  ).toEqual(['Today', 'Monday, December 28, 2026'])
  const [menu, , plan, mails] = list.querySelectorAll('[data-line]')
  expect(menu).toHaveTextContent('Fix the menuClient site')
  expect(plan).toHaveTextContent('Plan the week')
  // The heading says Work already.
  expect(plan).not.toHaveTextContent('Work')
  expect(mails).toHaveTextContent('Answer the mails')
  // The Journal has the same lines, with a search and periods.
  expect(screen.getByRole('link', { name: 'Open in Journal' })).toHaveAttribute(
    'href',
    '/home?category=2#journal',
  )
})

test.each([
  { window: 'a wide window', matches: true },
  { window: 'a narrow or low window', matches: false },
])(
  'in $window the list closes with its cross and with Escape, and the focus goes back to the category',
  async ({ matches }) => {
    // Arrange
    setRoomBeside(matches)
    const user = userEvent.setup()
    await openPage()
    const work = await screen.findByRole('button', { name: /^Work, / })

    // Act
    await user.click(work)
    await screen.findByText('Plan the week')
    expect(screen.getByRole('dialog', { name: 'Work' })).toBeVisible()
    // There the arrow keys scroll, and Enter changes nothing.
    expect(
      screen.getByRole('region', { name: 'Finished lines in Work' }),
    ).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Close Work' }))

    // Assert
    expect(screen.queryByText('Plan the week')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(work).toHaveFocus())

    // Act
    await user.keyboard('{Enter}')
    await screen.findByText('Plan the week')
    await user.keyboard('{Escape}')

    // Assert
    expect(screen.queryByText('Plan the week')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(work).toHaveFocus())
  },
)

test('no line is missing or double when a Mac sends and moves lines while older ones load', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 130; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  const { client } = await openPage()
  await user.click(
    screen.getByRole('button', { name: 'General, 130 finished lines' }),
  )
  await user.click(await screen.findByRole('button', { name: 'Show more' }))
  await screen.findByText('100 of 130')
  // The server gives 100 lines in one answer, so the page has to ask twice for the rest.
  server.beforeNextPage = (): void => {
    finish(1, '2026-12-30T11:59:00', 'Line from a Mac')
    server.lines.find(({ title }) => title === 'Line 128')!.categoryId = 2
  }

  // Act
  await user.click(screen.getByRole('button', { name: 'Show more' }))

  // Assert
  expect(await screen.findByText('Line 0')).toBeInTheDocument()
  // From line 129 down to line 0, each one once.
  expect(readLines()).toEqual(
    Array.from({ length: 130 }, (_, index) => `Line ${129 - index}`),
  )
  expect(
    screen.queryByRole('button', { name: 'Show more' }),
  ).not.toBeInTheDocument()

  // Act: the next refresh brings what has changed meanwhile.
  await act(async () => client.invalidateQueries())

  // Assert
  await screen.findByText('Line from a Mac')
  expect(readLines()).toHaveLength(130)
  expect(readLines().slice(0, 3)).toEqual([
    'Line from a Mac',
    'Line 129',
    'Line 127',
  ])
})

test('when older lines cannot load, the list says so, and the next press brings them', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 60; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  await openPage()
  await user.click(
    screen.getByRole('button', { name: 'General, 60 finished lines' }),
  )
  await screen.findByText('50 of 60')
  server.isJournalFailing = true

  // Act
  await user.click(screen.getByRole('button', { name: 'Show more' }))

  // Assert
  expect(await screen.findByText('Older lines could not load.')).toBeVisible()
  expect(readLines()).toHaveLength(50)

  // Act
  server.isJournalFailing = false
  await user.click(screen.getByRole('button', { name: 'Show more' }))

  // Assert
  expect(await screen.findByText('Line 0')).toBeInTheDocument()
  expect(readLines()).toHaveLength(60)
})

test('a list that cannot load says so, and Retry brings its lines and keeps the keyboard there', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  server.isJournalFailing = true
  await user.click(await screen.findByRole('button', { name: /^Work, / }))
  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.getByText('The lines could not load.')).toBeVisible()

  // Act
  server.isJournalFailing = false
  await user.click(retry)

  // Assert
  expect(await screen.findByText('Plan the week')).toBeVisible()
  await vi.waitFor(() =>
    expect(
      screen.getByRole('region', { name: 'Finished lines in Work' }),
    ).toHaveFocus(),
  )
})

test('after Show more the keyboard goes on at the first new line', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 60; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  await openPage()
  await user.click(
    screen.getByRole('button', { name: 'General, 60 finished lines' }),
  )
  await screen.findByText('Line 59')

  // Act
  await user.click(screen.getByRole('button', { name: 'Show more' }))

  // Assert
  const next = await screen.findByText('Line 9')
  await vi.waitFor(() => expect(next.closest('[data-line]')).toHaveFocus())
})

test('the keyboard goes on at the first new line, also when the last line above it has moved away', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 60; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  await openPage()
  await user.click(
    screen.getByRole('button', { name: 'General, 60 finished lines' }),
  )
  await screen.findByText('Line 10')
  server.lines.find(({ title }) => title === 'Line 10')!.categoryId = 2

  // Act
  await user.click(screen.getByRole('button', { name: 'Show more' }))

  // Assert
  const next = await screen.findByText('Line 9')
  await vi.waitFor(() => expect(next.closest('[data-line]')).toHaveFocus())
})

test('whoever opens a list again and shows more sees the lines as they are then', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 60; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  await openPage()
  const general = screen.getByRole('button', {
    name: 'General, 60 finished lines',
  })
  await user.click(general)
  await user.click(await screen.findByRole('button', { name: 'Show more' }))
  await screen.findByText('Line 5')
  await user.click(screen.getByRole('button', { name: 'Close General' }))
  server.lines.find(({ title }) => title === 'Line 5')!.title = 'Line five'

  // Act
  await user.click(general)
  await user.click(await screen.findByRole('button', { name: 'Show more' }))

  // Assert
  expect(await screen.findByText('Line five')).toBeInTheDocument()
})

test('a category that another tab deletes closes its list and says so', async () => {
  // Arrange
  const user = userEvent.setup()
  const { client } = await openPage()
  await user.click(
    await screen.findByRole('button', { name: /^Work \/ Client site, / }),
  )
  await screen.findByRole('region', {
    name: 'Finished lines in Work / Client site',
  })

  // Act
  for (const line of server.lines)
    if (line.categoryId === 3) line.categoryId = 2
  server.categories = server.categories.filter(({ id }) => id !== 3)
  await act(async () => client.invalidateQueries())

  // Assert
  expect(
    await screen.findByText('This category is no longer available.'),
  ).toBeInTheDocument()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
  expect(readCircles()).toEqual([
    'General, 1 finished line',
    'Work, 4 finished lines, 3 today',
  ])
})

test('a category gets a new name in the form of Manage categories, and the focus goes back to it', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await user.click(
    await screen.findByRole('button', { name: /^Work \/ Client site, / }),
  )

  // Act
  await user.click(await screen.findByRole('button', { name: 'Edit category' }))
  const form = await screen.findByRole('dialog', { name: 'Edit category' })
  const name = within(form).getByRole('textbox', { name: 'Name' })
  await user.clear(name)
  await user.type(name, 'Shop site')
  await user.click(within(form).getByRole('button', { name: 'Save changes' }))

  // Assert
  const row = await screen.findByRole('button', {
    name: 'Work / Shop site, 2 finished lines, 2 today',
  })
  await vi.waitFor(() => expect(row).toHaveFocus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(
    screen.getByText('Client site is called Shop site now.'),
  ).toBeInTheDocument()
  expect(server.categories.map(({ name }) => name)).toEqual([
    'General',
    'Work',
    'Shop site',
  ])
})

// Value: protects=the way back near the change; fails_when=the message with Undo is missing below the circles while the sidebar is open; no_claim=that the sidebar leaves it to the page, which AppSidebar.test.tsx has.
test('with the sidebar open, the message with Undo stands below the circles too', async () => {
  // Arrange
  const user = userEvent.setup()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider defaultOpen>
        <ExpView />
      </SidebarProvider>
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button', { name: 'Add category' }))

  // Act
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Garden')
  await user.click(screen.getByRole('button', { name: 'Create' }))

  // Assert
  expect(await screen.findByText('Garden is added.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Undo' })).toBeVisible()
})

test('a deleted category gives its lines to the chosen one, and Undo is the next stop', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await user.click(
    await screen.findByRole('button', { name: /^Work \/ Client site, / }),
  )
  await user.click(await screen.findByRole('button', { name: 'Edit category' }))

  // Act
  await user.click(
    await screen.findByRole('button', { name: 'Delete Work / Client site' }),
  )
  const question = await screen.findByRole('alertdialog')
  expect(question).toHaveTextContent(
    'No line is deleted. The 2 finished lines in it go to Work.',
  )
  await user.click(within(question).getByRole('button', { name: 'Delete' }))

  // Assert
  const news = await screen.findByText(
    'Client site is deleted. Its 2 finished lines are in Work now.',
  )
  await vi.waitFor(() =>
    expect(news.closest('[data-category-notice]')).toHaveFocus(),
  )
  await user.tab()
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus()
  expect(readCircles()).toEqual([
    'General, 1 finished line',
    'Work, 4 finished lines, 3 today',
  ])
})

test('a late answer does not close the form of another category, and its typed name stays', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await user.click(await screen.findByRole('button', { name: /^Work, / }))
  await user.click(await screen.findByRole('button', { name: 'Edit category' }))
  await user.type(
    await screen.findByRole('textbox', { name: 'Name' }),
    ' at home',
  )
  const answer = holdAnswers()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await user.click(screen.getByRole('button', { name: 'Cancel editing' }))
  await user.click(
    await screen.findByRole('button', { name: /Client site, 2 finished/ }),
  )
  await user.click(await screen.findByRole('button', { name: 'Edit category' }))
  const name = await screen.findByRole('textbox', { name: 'Name' })
  await user.clear(name)
  await user.type(name, 'Shop site')

  // Act
  await act(async () => answer())
  await vi.waitFor(() =>
    expect(server.categories[1]!.name).toBe('Work at home'),
  )

  // Assert
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Shop site')
})

test('lists and forms leave the history of the browser alone, and a press on another category opens it', async () => {
  // Arrange
  setRoomBeside(true)
  const back = vi.spyOn(window.history, 'back')
  const steps = window.history.length
  const user = userEvent.setup()
  await openPage()
  await user.click(await screen.findByRole('button', { name: /^Work, / }))
  await screen.findByText('Plan the week')

  // Act
  await user.click(screen.getByRole('button', { name: /^General, / }))

  // Assert
  expect(await screen.findByText('Call the bank')).toBeVisible()
  expect(screen.queryByText('Plan the week')).not.toBeInTheDocument()

  // Act
  await user.click(screen.getByRole('button', { name: 'Edit category' }))

  // Assert
  expect(
    await screen.findByRole('dialog', { name: 'Edit category' }),
  ).toBeVisible()
  expect(back).not.toHaveBeenCalled()
  expect(window.history.length).toBe(steps)
  expect(window.location.pathname + window.location.search).toBe('/exp')
})

test('Show more brings older lines, also while the list is being read again', async () => {
  // Arrange
  const user = userEvent.setup()
  server.lines = []
  for (let hour = 0; hour < 60; hour += 1)
    finish(
      1,
      new Date(Date.UTC(2026, 10, 1, hour)).toISOString(),
      `Line ${hour}`,
    )
  await openPage()
  const general = screen.getByRole('button', {
    name: 'General, 60 finished lines',
  })
  await user.click(general)
  await screen.findByText('50 of 60')
  await user.click(screen.getByRole('button', { name: 'Close General' }))
  const answer = holdAnswers()
  await user.click(general)

  // Act
  await user.click(await screen.findByRole('button', { name: 'Show more' }))
  answer()

  // Assert
  expect(await screen.findByText('Line 0')).toBeInTheDocument()
  expect(readLines()).toHaveLength(60)
})

test('after a recovery the page forgets the last try, and does not take the focus later', async () => {
  // Arrange
  server.isTodayFailing = true
  const user = userEvent.setup()
  const { client } = await openPage()
  await user.click(await screen.findByRole('button', { name: 'Retry today' }))
  await screen.findByText(/Last try: /)
  // The page recovers by itself a moment later.
  act(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
  })
  server.isTodayFailing = false
  await act(async () => client.invalidateQueries())
  await screen.findByText('3 finished lines today')
  expect(document.body).toHaveFocus()

  // Act: another refresh fails.
  server.isTodayFailing = true
  await act(async () => client.invalidateQueries())

  // Assert
  expect(
    await screen.findByText(
      'EXP+ could not refresh. These are the last loaded numbers.',
    ),
  ).toBeVisible()
  expect(document.body).toHaveFocus()
})

test('General keeps its name and its place, and offers no way to delete it', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await user.click(await screen.findByRole('button', { name: /^General, / }))

  // Act
  await user.click(await screen.findByRole('button', { name: 'Edit category' }))

  // Assert
  const form = await screen.findByRole('dialog', { name: 'Edit category' })
  expect(
    within(form).getByRole('button', { name: 'Select green color' }),
  ).toBeVisible()
  expect(within(form).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(form).queryByRole('combobox')).not.toBeInTheDocument()
  expect(
    within(form).queryByRole('button', { name: /^Delete/ }),
  ).not.toBeInTheDocument()
})

test('a new category stands on the page, and has nothing to open until the server knows it', async () => {
  // Arrange
  const user = userEvent.setup()
  await openPage()
  await screen.findByText('3 finished lines today')
  await user.click(screen.getByRole('button', { name: 'Add category' }))
  const form = await screen.findByRole('dialog', { name: 'New category' })
  const answer = holdAnswers()

  // Act
  await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Garden')
  await user.click(within(form).getByRole('button', { name: 'Create' }))

  // Assert
  const circles = screen.getByRole('list', { name: 'Categories', hidden: true })
  expect(await within(circles).findByText('Garden')).toBeInTheDocument()
  expect(within(circles).getByText('Creating…')).toBeInTheDocument()
  expect(
    within(circles).queryByRole('button', { name: /Garden/, hidden: true }),
  ).not.toBeInTheDocument()

  // Act
  answer()

  // Assert
  const garden = await screen.findByRole('button', {
    name: 'Garden, 0 finished lines',
  })
  // With many categories the new one stands below the edge of the window.
  await vi.waitFor(() => expect(garden).toHaveFocus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
