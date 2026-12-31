/**
 * Keeps which assignments "Add all by category" has made, until the tab is closed.
 *
 * `useLineChanges` reads it when a person comes back to the Skill Tree, so the way back for a whole history
 * does not end with a look at the Dashboard. Each account has its own entry, and `useForgetQueries` removes
 * them with the other copies. An entry holds numbers only, and the server ignores those of another account.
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

/** Forgets the assignments of every account, when a person logs out or deletes their account.
 * @example forgetKeptUndos()
 */
export function forgetKeptUndos(): void {
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(KEY_PREFIX)) window.sessionStorage.removeItem(key)
  } catch {
    // The browser denies its storage, so it keeps nothing either.
  }
}
