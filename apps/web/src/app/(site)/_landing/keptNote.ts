import type { NoteHistory } from './noteHistory'

/**
 * The note of the visitor while other pages of the site are open.
 *
 * {@link TryNote} writes it after every change and reads it when the visitor comes back. It lives in
 * the memory of the page, so a reload brings the example back and nothing is stored.
 */
export const keptNote: { history: NoteHistory | null } = { history: null }
