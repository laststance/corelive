/**
 * Keeps which assignments "Add all by category" has made, until the tab is closed.
 *
 * {@link useLineChanges} reads it when a person comes back to the page, so the way back for a whole history
 * does not end with a look at the Dashboard. Each account has its own entry; the server ignores numbers of
 * another account anyway.
 */
const KEY_PREFIX = 'corelive.skill-tree-added.'

/** Reads the kept assignments of an account.
 * @returns Their numbers, or none when nothing is kept or the browser allows no storage.
 * @example readKeptUndo(7) // => [81, 82]
 */
export function readKeptUndo(userId: number): number[] {
  try {
    const kept: unknown = JSON.parse(
      window.sessionStorage.getItem(KEY_PREFIX + userId) ?? '[]',
    )
    return Array.isArray(kept)
      ? kept.filter((id): id is number => typeof id === 'number')
      : []
  } catch {
    return []
  }
}

/** Keeps the assignments of an account, or forgets them when there are none.
 * @example keepUndo(7, [81, 82])
 */
export function keepUndo(userId: number, assignmentIds: number[]): void {
  try {
    if (assignmentIds.length === 0)
      window.sessionStorage.removeItem(KEY_PREFIX + userId)
    else
      window.sessionStorage.setItem(
        KEY_PREFIX + userId,
        JSON.stringify(assignmentIds),
      )
  } catch {
    // Without storage the undo ends with the visit of the page.
  }
}
