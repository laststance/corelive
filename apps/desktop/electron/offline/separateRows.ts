import type { DraftRow } from '@corelive/desktop-contract/offline-workspace'
import type { OfflineWorkspace } from '@corelive/desktop-contract/offline-workspace-v2'

import { uuidFrom } from './uuidFrom'

/**
 * Gives a line an identity of its own when another line of the note has the same one.
 *
 * CoreLive 0.37.0 and older could write such a note after another app had changed its file, and the next letter
 * deleted one of the two lines. The storage thread calls this for each file that it reads. The same file gives
 * the same identities, because it is read again after a failed save.
 * @param state - A workspace that was just read; changed in place.
 * @returns The same workspace. The line of a finished record keeps its identity, or else the first of the lines.
 * @example separateRows(state) // rows a, b, a => a, b and a new one, with their texts as they were
 */
export function separateRows(state: OfflineWorkspace): OfflineWorkspace {
  for (const draft of Object.values(state.drafts)) {
    const owners = new Map<string, DraftRow>()
    for (const row of draft.rows) {
      const owner = owners.get(row.id)
      if (!owner || (row.completionId && !owner.completionId))
        owners.set(row.id, row)
    }
    // One record has one line.
    const taken = new Set(
      [...owners.values()].map(({ completionId }) => completionId),
    )
    draft.rows = draft.rows.map((row, index) => {
      if (owners.get(row.id) === row) return row
      // With the revision, because a line can have been separated in an earlier state of the note.
      const id = uuidFrom(`${row.id}:${draft.revision}:${index}`)
      const { completionId } = row
      if (!completionId || taken.has(completionId))
        return { id, text: row.text }
      taken.add(completionId)
      const record = state.completions[completionId]
      if (record) record.lineId = id
      return { ...row, id }
    })
  }
  return state
}
