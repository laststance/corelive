import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'

/** The most pairs of lines that are compared; a longer change is matched by text alone. */
const PAIR_LIMIT = 1_000_000

/**
 * Finds the lines of a new text that a note had before, so that they keep their ids and tasks.
 *
 * A finished line that lost its id could not be undone in place, and of two equal lines the wrong one
 * would be undone. {@link WorkspaceService} calls it when a file that another app changed is loaded.
 * @param before - The rows of the note; each is used once.
 * @param rows - The rows of the new text, with new ids.
 * @returns The new rows, with the earlier row wherever the line is the same one.
 * @example keepRows([run], [{ id: 'new', text: '- [x] Run' }]) // => [run]
 */
export function keepRows(before: DraftRow[], rows: DraftRow[]): DraftRow[] {
  // What is equal at both ends did not change.
  let head = 0
  while (head < rows.length && before[head]?.text === rows[head]!.text) head++
  let tail = 0
  while (
    tail < Math.min(rows.length, before.length) - head &&
    before.at(-1 - tail)!.text === rows.at(-1 - tail)!.text
  )
    tail++
  const old = before.slice(head, before.length - tail)
  const next = rows.slice(head, rows.length - tail)
  const kept = longestInOrder(old, next)
  keepMoved(old, next, kept)
  return [
    ...before.slice(0, head),
    ...next.map((row, index) => kept.get(index) ?? row),
    ...before.slice(before.length - tail),
  ]
}

/** Matches as many lines as possible without changing their order, so an equal line in another part does not count.
 * @returns The earlier row by its place in `next`; empty when the change is too long to compare.
 * @example longestInOrder(old, next).get(0) // => the row that is line 0 now
 */
function longestInOrder(
  old: DraftRow[],
  next: DraftRow[],
): Map<number, DraftRow> {
  const kept = new Map<number, DraftRow>()
  if (old.length * next.length > PAIR_LIMIT) return kept
  const width = next.length + 1
  // How many lines can match from this pair on.
  const longest = new Uint32Array((old.length + 1) * width)
  for (let from = old.length - 1; from >= 0; from--)
    for (let to = next.length - 1; to >= 0; to--)
      longest[from * width + to] =
        old[from]!.text === next[to]!.text
          ? longest[(from + 1) * width + to + 1]! + 1
          : Math.max(
              longest[(from + 1) * width + to]!,
              longest[from * width + to + 1]!,
            )
  let from = 0
  let to = 0
  while (from < old.length && to < next.length) {
    if (old[from]!.text === next[to]!.text) kept.set(to++, old[from++]!)
    else if (
      longest[(from + 1) * width + to]! >= longest[from * width + to + 1]!
    )
      from++
    else to++
  }
  return kept
}

/** Adds the lines that moved to another place, in order.
 * @param kept - The matches so far; changed in place.
 * @example keepMoved(old, next, kept)
 */
function keepMoved(
  old: DraftRow[],
  next: DraftRow[],
  kept: Map<number, DraftRow>,
): void {
  const used = new Set(kept.values())
  const free = new Map<string, DraftRow[]>()
  for (const row of [...old].reverse()) {
    if (used.has(row)) continue
    const same = free.get(row.text)
    if (same) same.push(row)
    else free.set(row.text, [row])
  }
  for (const [index, { text }] of next.entries()) {
    const row = kept.has(index) ? undefined : free.get(text)?.pop()
    if (row) kept.set(index, row)
  }
}
