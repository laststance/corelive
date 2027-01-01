import { stripJournalSearchLineBreaks } from '@corelive/desktop-contract/journal-search'
import { ORPCError, os } from '@orpc/server'

import { shiftIsoDate } from '@/lib/shiftIsoDate'
import { splitSearchWords } from '@/lib/splitSearchWords'
import { toLocalDayKey } from '@/lib/toLocalDayKey'
import type { CategoryWithCount } from '@/server/schemas/category'
import {
  CompletedJournalInputSchema,
  DayDetailInputSchema,
  HeatmapInputSchema,
  type DayDetailTask,
} from '@/server/schemas/completed'
import { calculateStreaks } from '@/server/utils/calculateStreaks'

import type { FixtureSession } from './accountFixture'

const DEFAULT_SESSIONS: readonly FixtureSession[] = [
  [0, 1, 'Sketch the first spread'],
  [0, 2, 'Read the chapter on color'],
  [1, 1, 'Revise the cover illustration'],
  [1, 2, 'Finish the field guide'],
  [1, 1, 'Choose paper samples'],
  [3, 1, 'Print the first proof'],
  [4, 2, 'Annotate the field guide'],
  [6, 1, 'Photograph the binding'],
  [9, 2, 'Collect references for the cover'],
  [12, 1, 'Draft the introduction'],
  [12, 2, 'Read the interview notes'],
  [17, 1, 'Test the new ink'],
  [23, 2, 'Find the original field guide'],
  [29, 1, 'Copy the word λόγος'],
  [47, 2, 'Review the\r\n archive'],
  [88, 1, 'Start a sketchbook'],
]
/** Nine in the morning, for sessions without a time of their own. */
const DEFAULT_MINUTE = 9 * 60

type DatedCompletion = Omit<DayDetailTask, 'category'> & {
  categoryId: number
}

/**
 * Shares mutable completion history between the Home fixture's activity queries
 * and its category list and deletion handlers.
 * @param accountSessions - Completions of a larger made-up account; the small default set otherwise.
 * @example
 * const activity = createActivityFixture(categories, new URLSearchParams('activity=empty'))
 */
export function createActivityFixture(
  categories: ReadonlyMap<number, CategoryWithCount>,
  parameters: URLSearchParams,
  accountSessions: readonly FixtureSession[] = DEFAULT_SESSIONS,
) {
  const seededAt = new Date()
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const seedToday = toLocalDayKey(seededAt, browserZone)
  const mode = parameters.get('activity')
  let failNextHeatmap = mode === 'retry'
  const records =
    mode === 'empty' || parameters.has('delete') ? [] : accountSessions
  const datedEntries = records.map<DatedCompletion>(
    ([daysAgo, categoryId, title, minuteOfDay = DEFAULT_MINUTE], index) => {
      const date = shiftIsoDate(seedToday, -daysAgo)
      const morning = new Date(date + 'T00:00:00')
      morning.setMinutes(minuteOfDay)
      return {
        categoryId,
        source: 'completed',
        id: index + 1,
        title,
        // Keep today's sample visible even when the fixture opens before 09:00.
        completedAt: morning > seededAt ? seededAt : morning,
      }
    },
  )
  const describeParent = (category: CategoryWithCount) => {
    const parent = categories.get(category.parentId ?? -1)
    return parent
      ? { id: parent.id, name: parent.name, color: parent.color }
      : null
  }
  function describeEntry({
    categoryId,
    id,
    title,
    source,
    completedAt,
  }: DatedCompletion): DayDetailTask {
    const category = categories.get(categoryId)
    return {
      id,
      title,
      source,
      completedAt,
      category: category
        ? {
            id: category.id,
            name: category.name,
            color: category.color,
            parent: describeParent(category),
          }
        : null,
    }
  }
  function dayDetail(date: string, entries: readonly DatedCompletion[]) {
    const tasks = entries.map(describeEntry)
    const breakdown = [...categories.values()].flatMap((category) => {
      const { id, name, color } = category
      const count = tasks.filter((task) => task.category?.id === id).length
      return count
        ? [{ id, name, color, count, parent: describeParent(category) }]
        : []
    })
    return { date, tasks, count: tasks.length, categories: breakdown }
  }
  const completed = {
    heatmap: os.input(HeatmapInputSchema).handler(({ input }) => {
      // A single failure lets QA exercise the same retry button as a real network error.
      if (failNextHeatmap) {
        failNextHeatmap = false
        throw new ORPCError('INTERNAL_SERVER_ERROR')
      }
      const zone = input.timezone ?? null
      const now = toLocalDayKey(new Date(), zone)
      const today = input.through && input.through < now ? input.through : now
      const start = shiftIsoDate(today, 1 - input.days)
      const days = new Map<string, DatedCompletion[]>()
      for (const entry of datedEntries) {
        const date = toLocalDayKey(entry.completedAt, zone)
        if (date < start || date > today) continue
        const entries = days.get(date) ?? []
        entries.push(entry)
        days.set(date, entries)
      }
      const data = Array.from(days, ([date, entries]) => {
        const { count, categories } = dayDetail(date, entries)
        return { date, count, categories }
      })
      return {
        data,
        throughDate: today,
        // The Mac of this account sent its newest line two minutes after it was finished.
        lastReceivedAt: datedEntries[0]
          ? new Date(
              datedEntries[0].completedAt.getTime() + 120_000,
            ).toISOString()
          : null,
        firstDay: datedEntries.at(-1)
          ? toLocalDayKey(datedEntries.at(-1)!.completedAt, zone)
          : null,
        total: data.reduce((total, day) => total + day.count, 0),
        streaks: calculateStreaks(
          [...days.keys()],
          today,
          shiftIsoDate(today, -1),
        ),
      }
    }),
    dayDetail: os.input(DayDetailInputSchema).handler(({ input }) => {
      if (mode === 'no-today') throw new ORPCError('INTERNAL_SERVER_ERROR')
      const zone = input.timezone ?? null
      const entries = datedEntries.filter(
        ({ completedAt }) => toLocalDayKey(completedAt, zone) === input.date,
      )
      return dayDetail(input.date, entries)
    }),
    journal: os.input(CompletedJournalInputSchema).handler(({ input }) => {
      const fold = (value: string) =>
        stripJournalSearchLineBreaks(value).toLowerCase().replaceAll('ς', 'σ')
      const words = splitSearchWords(fold(input.search ?? ''))
      const entries = datedEntries.filter(
        ({ categoryId, completedAt, title }) =>
          (!input.categoryId ||
            input.categoryId === categoryId ||
            (input.includeSubcategories &&
              categories.get(categoryId)?.parentId === input.categoryId)) &&
          (!input.completedFrom || completedAt >= input.completedFrom) &&
          (!input.completedBefore || completedAt < input.completedBefore) &&
          words.every((word) => fold(title).includes(word)),
      )
      const end = input.offset + input.limit
      const hasMore = end < entries.length
      return {
        entries: entries.slice(input.offset, end).map(describeEntry),
        total: entries.length,
        hasMore,
        nextOffset: hasMore ? end : undefined,
      }
    }),
  }
  return {
    completed,
    /** Counts the current completions shown in a category's deletion preview.
     * @example activity.countCategoryRecords(2)
     */
    countCategoryRecords(id: number) {
      return datedEntries.filter((entry) => entry.categoryId === id).length
    },
    /** Moves the lines of a deleted category.
     * @returns The ids of the moved lines, for the way back.
     * @example activity.moveCategoryRecords(2, 1) // => [5, 9]
     */
    moveCategoryRecords(sourceId: number, destinationId: number): number[] {
      const moved = datedEntries.filter(
        (entry) => entry.categoryId === sourceId,
      )
      for (const entry of moved) entry.categoryId = destinationId
      return moved.map(({ id }) => id)
    },
    /** Puts lines back into a category that came back.
     * @returns How many there are.
     * @example activity.putLinesInto(2, new Set([5, 9])) // => 2
     */
    putLinesInto(categoryId: number, lineIds: ReadonlySet<number>): number {
      const lines = datedEntries.filter(({ id }) => lineIds.has(id))
      for (const line of lines) line.categoryId = categoryId
      return lines.length
    },
  }
}
