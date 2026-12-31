import { randomUUID } from 'node:crypto'

import {
  DEVICE_OWNER_ID,
  DEVICE_WORKSPACE_FILE_NAME,
  OfflineWorkspaceSchema,
  type OfflineWorkspace,
} from '@corelive/desktop-contract/offline-workspace-v2'

import { AtomicWorkspaceFile } from '../electron/offline/AtomicWorkspaceFile'

/** The categories of the `year` fixture. */
export const YEAR_CATEGORY_NAMES = ['General', 'Work', 'Home', 'Reading']
const DAYS = 365
/** Between two lines of today. */
const TODAY_STEP_MS = 23 * 60_000
/** Stands for a line that names the month before its day, because no other month fits. */
const INVOICE = 'Send the invoice'
const LINES = [
  INVOICE,
  'Water the plants',
  'Answer the question about the printer',
  'Read chapter 4, and write down the two parts that were hard to understand',
  'Book the train to Kyoto',
  'Fix the light in the hall',
  'Call the dentist',
  'Clean the kitchen',
  'Review the new sign-in page',
  'Bring the books back to the library',
  'Write the notes of the meeting',
  'Pay the rent',
]

/**
 * Finds how many lines the fixture has on a day, always the same for the same day.
 * Some weeks are full, some are empty, and weekends are calmer, so every level of the heatmap is there.
 * @param daysAgo - 0 for today.
 * @example linesOn(0) // => 3
 */
function linesOn(daysAgo: number): number {
  if (daysAgo === 0) return 3
  const noise = Math.abs(Math.sin(daysAgo * 12.9898) * 43758.5453) % 1
  const season = 0.5 + 0.5 * Math.sin(daysAgo / 19)
  const isWeekend = new Date(Date.now() - daysAgo * 864e5).getDay() % 6 === 0
  return Math.floor(noise * season * (isWeekend ? 4 : 10))
}

/** Names the month before a day, in English.
 * @example monthBefore(new Date(2027, 0, 1)) // => 'December'
 */
const monthBefore = (day: Date): string =>
  new Date(day.getFullYear(), day.getMonth() - 1, 1).toLocaleDateString('en', {
    month: 'long',
  })

/** Builds a line that was finished on this Mac and never left it.
 * @example finishedLine(0, 5) // => finished today
 */
function finishedLine(
  daysAgo: number,
  index: number,
): OfflineWorkspace['completions'][string] {
  const at = new Date()
  // Setting the hour of a calendar day keeps each line on its day, also when the clocks change.
  at.setDate(at.getDate() - daysAgo)
  if (daysAgo > 0) at.setHours(18 - index, (index * 17 + daysAgo) % 60, 0, 0)
  else {
    // Today's lines lie just behind now, so none is in the future, and right after midnight none is yesterday's.
    const midnight = new Date(at).setHours(0, 0, 0, 0)
    at.setTime(Math.max(midnight, at.getTime() - (index + 1) * TODAY_STEP_MS))
  }
  const line = LINES[(daysAgo * 5 + index) % LINES.length]!
  const title = line === INVOICE ? `${line} for ${monthBefore(at)}` : line
  const category = (daysAgo + index) % YEAR_CATEGORY_NAMES.length
  const categoryId = `00000000-0000-4000-8000-${String(category + 1).padStart(12, '0')}`
  return {
    id: randomUUID(),
    categoryId,
    originalCategoryId: categoryId,
    title,
    rawText: title,
    lineId: randomUUID(),
    lineIndex: 0,
    completedAt: at.getTime(),
    originalCompletedAt: at.getTime(),
    timezone: 'Asia/Tokyo',
    revision: 1,
    undoUntil: at.getTime(),
    cancelled: false,
    restored: false,
    remote: null,
    clearAfter: null,
    cleared: false,
  }
}

/** Puts a year of finished lines into a fixture workspace, for `qa:offline-editor --fixture year`.
 * @param directory - The folder of the temporary workspace.
 * @example await addYearOfLines(data)
 */
export async function addYearOfLines(directory: string): Promise<void> {
  const file = new AtomicWorkspaceFile({
    directory,
    ownerId: DEVICE_OWNER_ID,
    fileName: DEVICE_WORKSPACE_FILE_NAME,
    parse: OfflineWorkspaceSchema.parse,
  })
  const lines = Array.from({ length: DAYS }, (_, daysAgo) =>
    Array.from({ length: linesOn(daysAgo) }, (__, index) =>
      finishedLine(daysAgo, index),
    ),
  ).flat()
  await file.update((current) => ({
    ...current,
    revision: current.revision + 1,
    completions: Object.fromEntries(lines.map((line) => [line.id, line])),
  }))
}
