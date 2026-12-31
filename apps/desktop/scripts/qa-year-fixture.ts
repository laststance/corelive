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
/** The lines of today, newest first. The start page of the website lists the same day. */
const TODAY = [
  { title: 'Repair the broken links', category: 'Work', at: [14, 10] },
  { title: 'How houseplants drink', category: 'Reading', at: [11, 20] },
  { title: 'Fix the lamp', category: 'General', at: [9, 40] },
  { title: 'Pay the rent', category: 'General', at: [9, 20] },
  { title: 'Send the invoice', category: 'General', at: [9, 5] },
] as const
const LINES = [
  'Send the invoice',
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
 * @example linesOn(0) // => 5
 */
function linesOn(daysAgo: number): number {
  if (daysAgo === 0) return TODAY.length
  const noise = Math.abs(Math.sin(daysAgo * 12.9898) * 43758.5453) % 1
  const season = 0.5 + 0.5 * Math.sin(daysAgo / 19)
  const isWeekend = new Date(Date.now() - daysAgo * 864e5).getDay() % 6 === 0
  return Math.floor(noise * season * (isWeekend ? 4 : 10))
}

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
    // Early in the day a line would lie in the future. It stands just before now then, and never before midnight.
    const midnight = new Date(at).setHours(0, 0, 0, 0)
    const latest = at.getTime() - (index + 1) * 60_000
    const [hour, minute] = TODAY[index]!.at
    at.setTime(
      Math.max(midnight, Math.min(latest, at.setHours(hour, minute, 0, 0))),
    )
  }
  const line = daysAgo === 0 ? TODAY[index] : undefined
  const title = line?.title ?? LINES[(daysAgo * 5 + index) % LINES.length]!
  const category = line
    ? YEAR_CATEGORY_NAMES.indexOf(line.category)
    : (daysAgo + index) % YEAR_CATEGORY_NAMES.length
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
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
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
