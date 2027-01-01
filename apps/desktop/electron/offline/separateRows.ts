import { randomUUID } from 'node:crypto'

import type { OfflineWorkspace } from '@corelive/desktop-contract/offline-workspace-v2'

/**
 * Gives a line an identity of its own when an earlier line of the note has the same one.
 *
 * CoreLive 0.37.0 and older could write such a note after another app had changed its file, and the next letter
 * deleted one of the two lines. The storage thread calls this for each file that it reads.
 * @param state - A workspace that was just read; changed in place.
 * @returns The same workspace. The first of two lines keeps the record of a finished line, which has one line.
 * @example separateRows(state) // rows a, b, a => a, b and a new one, with their texts as they were
 */
export function separateRows(state: OfflineWorkspace): OfflineWorkspace {
  for (const draft of Object.values(state.drafts)) {
    const taken = new Set<string>()
    draft.rows = draft.rows.map((row) => {
      const isOwn = !taken.has(row.id)
      taken.add(row.id)
      return isOwn ? row : { id: randomUUID(), text: row.text }
    })
  }
  return state
}
