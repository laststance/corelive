import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'

/**
 * Finds the lines of a new text that a note had before, so that they keep their ids and tasks.
 *
 * A finished line that lost its id could not be undone in place, and of two equal lines the wrong one
 * would be undone. {@link WorkspaceService} calls it when a file that another app changed is loaded.
 * A line that is there once in both texts, such as a heading, is surely the same one. It tells the
 * equal lines below it apart, also after their part of the note moved.
 * @param before - The rows of the note; each is used once.
 * @param rows - The rows of the new text, with new ids.
 * @returns The new rows, with the earlier row wherever the line is the same one.
 * @example keepRows([run], [{ id: 'new', text: '- [x] Run' }]) // => [run]
 */
export function keepRows(before: DraftRow[], rows: DraftRow[]): DraftRow[] {
  const onceBefore = textsThereOnce(before)
  const onceNow = textsThereOnce(rows)
  const isLandmark = (text: string): boolean =>
    onceBefore.has(text) && onceNow.has(text)
  const kept = new Map<number, DraftRow>()
  keepEqual(
    before,
    rows,
    kept,
    namesBelowLandmarks(before, isLandmark),
    namesBelowLandmarks(rows, isLandmark),
  )
  keepBetween(before, rows, kept)
  // What is left moved away from its landmark.
  keepEqual(before, rows, kept, textsOf(before), textsOf(rows))
  return rows.map((row, index) => kept.get(index) ?? row)
}

/** Reads the texts of rows.
 * @example textsOf([{ id: 'a', text: 'Run' }]) // => ['Run']
 */
const textsOf = (rows: DraftRow[]): string[] => rows.map(({ text }) => text)

/** Lists the texts that are in a note exactly once.
 * @example textsThereOnce(rows).has('# Work')
 */
function textsThereOnce(rows: DraftRow[]): Set<string> {
  const once = new Set<string>()
  const seen = new Set<string>()
  for (const { text } of rows) {
    if (seen.has(text)) once.delete(text)
    else once.add(text)
    seen.add(text)
  }
  return once
}

/** Names each line by the landmark above it and its own text; a landmark by its own text alone.
 * @example namesBelowLandmarks(rows, isLandmark) // => ['# Work', '# Work\n- [x] Run']
 */
function namesBelowLandmarks(
  rows: DraftRow[],
  isLandmark: (text: string) => boolean,
): string[] {
  let landmark = ''
  return rows.map(({ text }) => {
    if (!isLandmark(text)) return `${landmark}\n${text}`
    landmark = text
    return text
  })
}

/** Keeps lines whose names are equal, in order.
 * @param kept - The matches so far, by the place in `rows`; changed in place.
 * @example keepEqual(before, rows, kept, textsOf(before), textsOf(rows))
 */
function keepEqual(
  before: DraftRow[],
  rows: DraftRow[],
  kept: Map<number, DraftRow>,
  namesBefore: string[],
  names: string[],
): void {
  const used = new Set(kept.values())
  /** The rows that are still free, by name; the first one is at the end. */
  const free = new Map<string, DraftRow[]>()
  for (let index = before.length - 1; index >= 0; index--) {
    const row = before[index]!
    if (used.has(row)) continue
    const same = free.get(namesBefore[index]!)
    if (same) same.push(row)
    else free.set(namesBefore[index]!, [row])
  }
  for (const index of rows.keys()) {
    const row = kept.has(index) ? undefined : free.get(names[index]!)?.pop()
    if (row) kept.set(index, row)
  }
}

/** Keeps equal lines that stand between the same two known lines as before.
 * @param kept - The matches so far, by the place in `rows`; changed in place.
 * @example keepBetween(before, rows, kept)
 */
function keepBetween(
  before: DraftRow[],
  rows: DraftRow[],
  kept: Map<number, DraftRow>,
): void {
  const used = new Set(kept.values())
  const placeOf = new Map(before.map((row, index) => [row, index]))
  const free = new Map<string, number[]>()
  for (const [index, row] of before.entries()) {
    if (used.has(row)) continue
    const same = free.get(row.text)
    if (same) same.push(index)
    else free.set(row.text, [index])
  }
  /** The place in `before` of the next known line, for each new line. */
  const ends: number[] = []
  let end = before.length
  for (let index = rows.length - 1; index >= 0; index--) {
    ends[index] = end
    end = placeOf.get(kept.get(index)!) ?? end
  }
  let start = -1
  for (const [index, { text }] of rows.entries()) {
    const known = kept.get(index)
    const place = known
      ? placeOf.get(known)
      : free.get(text)?.find(
          (at) =>
            at > start &&
            at < ends[index]! &&
            // A known line that moved up leads back to lines that are taken already.
            !used.has(before[at]!),
        )
    if (place === undefined) continue
    const row = before[place]!
    kept.set(index, row)
    used.add(row)
    start = place
  }
}
