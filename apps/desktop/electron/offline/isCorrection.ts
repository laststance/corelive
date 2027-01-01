/** Counts how many letters two words have in common from their start, without the spaces between them.
 * @example countEqual([...'Tea'], [...'Team']) // => 3
 */
function countEqual(one: string[], other: string[]): number {
  const end = one.findIndex((letter, index) => letter !== other[index])
  return end < 0 ? one.length : end
}

/**
 * Tells whether a finished line was only corrected, or whether another line stands in its place.
 *
 * {@link WorkspaceService} asks before Undo opens a line with the words that the note has now. When they
 * are other ones, the finished words would come back nowhere.
 * @param finished - The words of the record.
 * @param now - The words behind the check mark in the note.
 * @returns
 * - At least half of the finished letters are still there, at the start and at the end: true
 * - Fewer, or none: false
 * @example isCorrection('Email the landlort', 'Email the landlord') // => true
 * @example isCorrection('Tea', 'Coffee') // => false
 */
export function isCorrection(finished: string, now: string): boolean {
  const before = [...finished.replace(/\s/g, '')]
  const after = [...now.replace(/\s/g, '')]
  const atStart = countEqual(before, after)
  const atEnd = countEqual(
    before.slice(atStart).reverse(),
    after.slice(atStart).reverse(),
  )
  return (atStart + atEnd) * 2 >= before.length
}
