import type { DayDetailTask } from '@/server/schemas/completed'

/** The most that the server gives in one answer. */
const PAGE_SIZE = 100

type JournalInput = { limit: number; offset: number; completedBefore?: Date }
type JournalPage = { entries: DayDetailTask[]; total: number; hasMore: boolean }

/**
 * Collects finished lines, newest first: all of them, or as many as are enough.
 *
 * Each answer starts at the time of the last line that is already here, and not at a number. A line that
 * is finished or undone on a Mac meanwhile moves the numbers, and then one line would be missing and
 * another one double. {@link LineExport} calls it, the copy of the Journal, and an open category of EXP+.
 * @param fetchPage - Asks the server for one page of the journal.
 * @param onProgress - Receives how many lines are here, and how many there were at the start.
 * @param enough - How many lines are wanted, when it is not every one.
 * @returns Every line once.
 * @throws Whatever `fetchPage` throws; there is no file with a part of the lines.
 * @example const lines = await collectLines(fetchPage, (done, total) => show(done, total))
 */
export async function collectLines(
  fetchPage: (input: JournalInput) => Promise<JournalPage>,
  onProgress: (done: number, total: number) => void,
  enough = Infinity,
): Promise<DayDetailTask[]> {
  const lines = new Map<string, DayDetailTask>()
  let input: JournalInput = { limit: PAGE_SIZE, offset: 0 }
  let total: number | null = null

  for (;;) {
    const page = await fetchPage(input)
    total ??= page.total
    // The first line of a page can be the last one of the page before.
    for (const line of page.entries)
      lines.set(`${line.source}:${line.id}`, line)
    onProgress(lines.size, Math.max(total, lines.size))
    const last = page.entries.at(-1)
    if (!page.hasMore || !last || lines.size >= enough)
      return [...lines.values()].slice(0, enough)

    const completedBefore = new Date(last.completedAt.getTime() + 1)
    // A whole page from one single moment, such as an import: only the number goes on from here. Half
    // of the page comes again, so a line that is undone right now moves no other one past its end.
    input =
      input.completedBefore?.getTime() === completedBefore.getTime()
        ? { ...input, offset: input.offset + PAGE_SIZE / 2 }
        : { limit: PAGE_SIZE, offset: 0, completedBefore }
  }
}
