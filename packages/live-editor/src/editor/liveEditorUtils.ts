/**
 * @fileoverview Pure helpers for the LiveEditor editor.
 *
 * The editor uses a single-line markdown checkbox grammar:
 *
 *     - [ ] something to do      ← unchecked
 *     - [x] finished something   ← checked, promoted to a Completed row
 *
 * Toggling an unchecked box flips it to `[x]` and emits a `Completed` create
 * with the line text (sans prefix). Toggling back within the 5-second toast
 * window calls `Completed.delete` with the row id we cached.
 *
 * The complete command also finishes a plain (non-checkbox) line:
 * `markPlainLineCompleted` wraps it as `- [x] <text>` so an ordinary prose line
 * can be logged without first typing the `- [ ]` markdown.
 *
 * Why a separate utils file: parsing/serialization stays pure so the editor
 * component can stay focused on UI/IPC orchestration and is easy to unit-test.
 *
 * @module liveEditorUtils
 */

import type { CompletionSyncOperation } from '@corelive/desktop-contract/offline-workspace'

/**
 * Regex for a markdown checkbox line. Captures leading indentation in group 1,
 * the `[ ]`/`[x]` state in group 2, and the title in group 3. Exported so every
 * LiveEditor caller shares one source of truth for checkbox detection instead
 * of redefining the grammar.
 */
const CHECKBOX_LINE_REGEX = /^([ \t]*)- \[([ x])\] (.+)$/s

/** Maximum allowed Completed.title length, mirroring the `varchar(255)` title column in `apps/web/src/db/schema.ts`. */
export const COMPLETED_TITLE_MAX_LENGTH = 255

/**
 * Zero-based line index inside the LiveEditor textarea. Reused as the key for
 * `checkedRowsRef` so a line and its persisted Completed row stay associated.
 *
 * @example
 * const lineIndex: LiveEditorLineIndex = 3 // 4th line of the textarea
 */
type LiveEditorLineIndex = number

/**
 * Title of a Completed row created from a LiveEditor checkbox line. Aliased to
 * `CompletionSyncOperation['title']` so any future schema-level constraint (e.g. branding)
 * propagates here without hand-editing.
 *
 * @example
 * const title: LiveEditorCompletedTitle = "buy milk"
 */
type LiveEditorCompletedTitle = CompletionSyncOperation['title']

/** A single parsed checkbox line. */
type ParsedCheckbox = Readonly<{
  /** Zero-based line index in the original text. */
  lineIndex: LiveEditorLineIndex
  /** Original spaces/tabs before `-`, preserved when toggling nested tasks. */
  leadingWhitespace: string
  /** True when the box is `[x]`, false when `[ ]`. */
  checked: boolean
  /** The text after `- [x] ` / `- [ ] ` (already trimmed). */
  title: LiveEditorCompletedTitle
}>

/**
 * Parse a single line into a ParsedCheckbox, or return null when the line is
 * not a checkbox line.
 *
 * @param line - Raw line of text (no trailing newline).
 * @param lineIndex - Index of this line within the source text.
 * @returns ParsedCheckbox when the line matches an optionally indented dash checkbox, else null.
 * @example
 * parseCheckboxLine('  - [x] write tests', 3)
 * // → { lineIndex: 3, leadingWhitespace: '  ', checked: true, title: 'write tests' }
 * parseCheckboxLine('plain text', 0) // → null
 */
export function parseCheckboxLine(
  line: string,
  lineIndex: LiveEditorLineIndex,
): ParsedCheckbox | null {
  const match = CHECKBOX_LINE_REGEX.exec(line)
  if (!match) return null

  const leadingWhitespace = match[1]
  const mark = match[2]
  const rest = match[3]
  if (leadingWhitespace === undefined) return null
  if (mark === undefined || rest === undefined) return null

  const title = rest.trim()
  if (title.length === 0) return null

  return {
    lineIndex,
    leadingWhitespace,
    checked: mark === 'x',
    title,
  }
}

/**
 * What makes two rows the same task: the text without outer spaces and an open checkbox.
 *
 * The Daily lines form drops repeated lines with it, and the workspace leaves out a daily line
 * that is still open in the note.
 * @param text - One row, as written.
 * @returns The text to compare.
 * @example getTaskKey('- [ ] Run ') // => 'Run'
 */
export function getTaskKey(text: string): string {
  // Trimmed first: a pasted line can start with a space that a checkbox line does not allow.
  const line = text.trim()
  return parseCheckboxLine(line, 0)?.title ?? line
}

/**
 * Drops lines that are the same task as an earlier one.
 *
 * The Daily lines form uses it before it checks the size of the list, and the workspace before it
 * saves one from anywhere else.
 * @param lines - One task per entry.
 * @returns The list without repeats, each task as it was written first.
 * @example uniqueTaskLines(['Run', '- [ ] Run', 'Read']) // => ['Run', 'Read']
 */
export function uniqueTaskLines(lines: string[]): string[] {
  const seen = new Set<string>()
  return lines.filter((line) => {
    const key = getTaskKey(line)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** A checked checkbox row split so a strike can cover only its visible title. */
type FinishedLineParts = Readonly<{
  /** Indentation plus the `- [x] ` marker and any spaces before the title — never struck. */
  prefix: string
  /** The title from its first to its last visible character — the only struck part. */
  title: string
  /** Spaces/tabs after the title — kept out of the strike so the line ends at the last glyph. */
  trailing: string
}>

/**
 * Splits a checked checkbox row into marker, title and trailing whitespace for the
 * finished-line strike. Uses the same grammar as {@link parseCheckboxLine}, so a row
 * is struck exactly when the complete command would read it as finished.
 * Called by the editor surface's strike overlay for every rendered row.
 *
 * @param line - One raw row of the note (no trailing newline).
 * @returns
 * - Checked row: its prefix, title and trailing whitespace (concatenation equals `line`)
 * - Unchecked, plain, blank or empty-title row: null
 * @example
 * splitFinishedLine('  - [x] ship it  ')
 * // → { prefix: '  - [x] ', title: 'ship it', trailing: '  ' }
 * splitFinishedLine('- [ ] ship it') // → null
 */
export function splitFinishedLine(line: string): FinishedLineParts | null {
  const parsed = parseCheckboxLine(line, 0)
  // Only a finished row is struck; unchecked and plain rows stay undecorated.
  if (!parsed?.checked) return null
  // The title is the trimmed final capture, so it ends where the row's trailing whitespace begins.
  const titleEnd = line.trimEnd().length
  const titleStart = titleEnd - parsed.title.length
  return {
    prefix: line.slice(0, titleStart),
    title: parsed.title,
    trailing: line.slice(titleEnd),
  }
}

/**
 * Walk the full document and collect every checkbox line.
 *
 * @param text - The editor's full text contents.
 * @returns Array of ParsedCheckbox in document order.
 * @example
 * parseAllCheckboxes('- [ ] a\n- [x] b\nplain') // → [{0,false,'a'},{1,true,'b'}]
 */
export function parseAllCheckboxes(text: string): ParsedCheckbox[] {
  const lines = text.split('\n')
  const out: ParsedCheckbox[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === undefined) continue
    const parsed = parseCheckboxLine(line, i)
    if (parsed) out.push(parsed)
  }
  return out
}

/**
 * Replace the checkbox marker on a specific line, leaving all other lines
 * untouched. Returns the original text when the line is not a checkbox.
 *
 * @param text - The full document text.
 * @param lineIndex - Zero-based index of the line to flip.
 * @param checked - Desired checkbox state (`true` → `[x]`, `false` → `[ ]`).
 * @returns The updated text.
 * @example
 * setCheckboxStateAtLine('- [ ] todo\nfoo', 0, true) // → '- [x] todo\nfoo'
 */
export function setCheckboxStateAtLine(
  text: string,
  lineIndex: LiveEditorLineIndex,
  checked: boolean,
): string {
  const lines = text.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return text

  const line = lines[lineIndex]
  if (line === undefined) return text
  const parsed = parseCheckboxLine(line, lineIndex)
  if (!parsed) return text

  const mark = checked ? 'x' : ' '
  lines[lineIndex] = `${parsed.leadingWhitespace}- [${mark}] ${parsed.title}`
  return lines.join('\n')
}

/**
 * Replace the entire content of one line, leaving every other line verbatim.
 * Used by the complete command's failure-rollback to restore an original plain
 * prose line (e.g. `buy milk`) rather than leaving the optimistic
 * `- [x] buy milk` skeleton when the Completed-create rejects. Returns the
 * original text for out-of-range indices, mirroring `setCheckboxStateAtLine`.
 *
 * @param text - The full document text.
 * @param lineIndex - Zero-based index of the line to overwrite.
 * @param newLine - Replacement content for that line (no trailing newline).
 * @returns The updated text, or the original when `lineIndex` is out of range.
 * @example
 * replaceLineAtIndex('- [x] buy milk\ndishes', 0, 'buy milk')
 * // → 'buy milk\ndishes'
 */
export function replaceLineAtIndex(
  text: string,
  lineIndex: LiveEditorLineIndex,
  newLine: string,
): string {
  const lines = text.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return text
  lines[lineIndex] = newLine
  return lines.join('\n')
}

/**
 * Remove one line entirely, joining the surrounding lines. Used by the
 * clear-on-complete setting: once a finished line's undo window closes, the
 * `- [x] <title>` line is dropped so the LiveEditor scratchpad stays clean.
 * Returns the original text for out-of-range indices, mirroring
 * `replaceLineAtIndex`.
 *
 * @param text - The full document text.
 * @param lineIndex - Zero-based index of the line to delete.
 * @returns The text with that line removed, or the original when out of range.
 * @example
 * removeLineAtIndex('- [x] buy milk\ndishes', 0) // → 'dishes'
 * removeLineAtIndex('a\nb\nc', 1)                 // → 'a\nc'
 */
export function removeLineAtIndex(
  text: string,
  lineIndex: LiveEditorLineIndex,
): string {
  const lines = text.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return text
  lines.splice(lineIndex, 1)
  return lines.join('\n')
}

/**
 * Insert a line at a (clamped) index — the inverse of `removeLineAtIndex`, used
 * by the optimistic clear-on-complete flow to restore a line that was removed
 * the instant it completed (toast Undo / failed-create rollback). The index is
 * clamped to `[0, lines.length]` so a drifted/stale index never throws and the
 * line always lands in-document; an empty document returns just the line so a
 * remove→insert round-trip is lossless (no spurious trailing newline).
 *
 * @param text - The full document text.
 * @param lineIndex - Desired zero-based insertion index (clamped in range).
 * @param newLine - The line content to insert (no trailing newline).
 * @returns The text with `newLine` spliced in at the clamped index.
 * @example
 * insertLineAtIndex('a\nc', 1, '- [ ] b') // → 'a\n- [ ] b\nc'
 * insertLineAtIndex('', 0, '- [ ] b')     // → '- [ ] b'
 * insertLineAtIndex('a', 9, 'b')          // → 'a\nb' (clamped to end)
 */
export function insertLineAtIndex(
  text: string,
  lineIndex: LiveEditorLineIndex,
  newLine: string,
): string {
  // Empty document: return just the line so remove('x')→insert restores 'x'
  // exactly, instead of 'x\n' (splicing into [''] would keep the empty tail).
  if (text === '') return newLine
  const lines = text.split('\n')
  const clampedIndex = Math.max(0, Math.min(lineIndex, lines.length))
  lines.splice(clampedIndex, 0, newLine)
  return lines.join('\n')
}

/**
 * Character offset of the start of a given line — used to reposition the caret
 * after the optimistic clear changes the line count (a removed line shifts all
 * following text up, so the caret must move with it). Clamps past-the-end to the
 * document length so completing the final line drops the caret at doc end.
 *
 * @param text - The full document text.
 * @param lineIndex - Zero-based line whose start offset is wanted.
 * @returns
 * - The char index of that line's first character when in range.
 * - `text.length` when `lineIndex` is past the last line (e.g. the final line
 *   was just removed and nothing shifted up into its slot).
 * @example
 * lineStartOffset('a\nbb\nccc', 1) // → 2  (after 'a' + '\n')
 * lineStartOffset('a\nbb\nccc', 3) // → 8  (past the end → doc length)
 */
export function lineStartOffset(
  text: string,
  lineIndex: LiveEditorLineIndex,
): number {
  const lines = text.split('\n')
  if (lineIndex >= lines.length) return text.length
  const clampedIndex = Math.max(0, lineIndex)
  let offset = 0
  for (let i = 0; i < clampedIndex; i++) {
    // +1 for the '\n' separator that join() puts back between lines.
    offset += (lines[i]?.length ?? 0) + 1
  }
  return offset
}

/**
 * Matches an empty checkbox skeleton — an indented checkbox prefix with no title, e.g.
 * `  - [ ]`, `- [x]`, `- []` (optional trailing whitespace). These have nothing
 * to record, so the complete command must skip them rather than logging a junk
 * `- [ ]` title.
 */
const EMPTY_CHECKBOX_SKELETON_REGEX = /^[ \t]*- \[[ xX]?\]\s*$/

/**
 * Result of wrapping a plain line as a checked checkbox for the complete
 * command. `text` is the full note with the caret line rewritten; `title` is
 * the content to persist.
 */
type PlainLineCompletion = Readonly<{
  /** Full note text with the caret line rewritten as `- [x] <title>`. */
  text: string
  /** Trimmed line content to persist (uncapped; promote caps it for the DB). */
  title: LiveEditorCompletedTitle
}>

/**
 * Wrap a plain (non-checkbox) line as a checked checkbox so the complete
 * command (Cmd/Ctrl+Enter) can finish an ordinary prose line, not only a
 * pre-formatted `- [ ]` box. Called from `LiveEditor.handleKeyDown` when
 * `parseCheckboxLine` returns null for the caret line.
 *
 * @param text - The editor's full text contents.
 * @param lineIndex - Zero-based index of the caret line to complete.
 * @returns
 * - `{ text, title }` when the caret line is plain and non-blank: `text` has
 *   that line rewritten as `- [x] <trimmed content>`; `title` is the trimmed
 *   content (uncapped, matching how the checkbox path passes `parsed.title`).
 * - `null` when the line is missing, blank, an empty checkbox skeleton, or an
 *   already well-formed checkbox line (the caller's toggle path owns that).
 * @example
 * markPlainLineCompleted('buy milk', 0)
 * // → { text: '- [x] buy milk', title: 'buy milk' }
 * markPlainLineCompleted('a\nb', 1) // → { text: 'a\n- [x] b', title: 'b' }
 * markPlainLineCompleted('- [ ] todo', 0) // → null (already a checkbox)
 * markPlainLineCompleted('   ', 0)         // → null (blank)
 */
export function markPlainLineCompleted(
  text: string,
  lineIndex: LiveEditorLineIndex,
): PlainLineCompletion | null {
  const lines = text.split('\n')
  if (lineIndex < 0 || lineIndex >= lines.length) return null

  const line = lines[lineIndex]
  if (line === undefined) return null
  // A well-formed checkbox line is owned by the toggle path, not this one.
  if (parseCheckboxLine(line, lineIndex)) return null
  // An empty checkbox skeleton has no content worth recording.
  if (EMPTY_CHECKBOX_SKELETON_REGEX.test(line)) return null

  const title = line.trim()
  if (title.length === 0) return null

  lines[lineIndex] = `- [x] ${title}`
  return { text: lines.join('\n'), title }
}

/**
 * Clamp a Completed title to the schema-imposed max length.
 *
 * Why a helper instead of inline `slice`: keeps the magic number co-located
 * with the schema and prevents drift if the column width ever changes.
 *
 * @param raw - Untrimmed title text from a checkbox line.
 * @returns A safe-to-send title (trimmed and length-capped).
 * @example
 * normalizeCompletedTitle('  hello world  ') // → 'hello world'
 */
export function normalizeCompletedTitle(raw: string): LiveEditorCompletedTitle {
  const trimmed = raw.trim()
  if (trimmed.length <= COMPLETED_TITLE_MAX_LENGTH) return trimmed
  // An emoji can be two units long, and half of one is no character.
  return trimmed
    .slice(0, COMPLETED_TITLE_MAX_LENGTH)
    .replace(/[\uD800-\uDBFF]$/, '')
}

/** Finds the row that holds the caret, with where it starts.
 * @example rowAt('One\nTwo', 5) // => { row: 'Two', start: 4 }
 */
export function rowAt(
  text: string,
  caret: number,
): { row: string; start: number } {
  const start = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1
  const end = text.indexOf('\n', caret)
  return { row: text.slice(start, end < 0 ? undefined : end), start }
}

/** Tells whether the caret stands right behind the words of a finished line.
 * Whoever goes on writing there after Command+Enter means the next line.
 * @example isAtFinishedEnd('- [x] Ship it', 13) // => true
 */
export function isAtFinishedEnd(text: string, caret: number): boolean {
  const { row, start } = rowAt(text, caret)
  return caret === start + row.length && splitFinishedLine(row) !== null
}

/**
 * Tells whether a letter behind the words of a finished line begins the next line, instead of correcting that one.
 *
 * It does where the caret stands since the finish, Undo, Redo or the opening of the note, and behind the last
 * line of the note, because whoever clicks there wants to go on. LiveEditor and the note on the start page of
 * the website ask before each letter. They leave it out while somebody corrects that line, or a word that is
 * typed again would be torn apart.
 * @param knownCaret - Where the caret stands since then, or null after any other change or click.
 * @example startsNextLine('- [x] One\n- [x] Two', 9, null) // => false, "One" gets the letter
 * @example startsNextLine('- [x] One\n- [x] Two', 19, null) // => true
 */
export function startsNextLine(
  text: string,
  caret: number,
  knownCaret: number | null,
): boolean {
  return (
    isAtFinishedEnd(text, caret) &&
    (caret === knownCaret || caret === text.length)
  )
}

/** Finds where the words of a finished line start when the caret is inside its `- [x] `.
 * @returns The place, or null for every other caret.
 * @example titleStartAt('- [x] Ship it', 3) // => 6
 */
export function titleStartAt(text: string, caret: number): number | null {
  const { row, start } = rowAt(text, caret)
  const prefix = splitFinishedLine(row)?.prefix.length ?? 0
  return caret < start + prefix ? start + prefix : null
}

/** Tells whether a row has words that are not finished yet.
 * @example isOpenLine('- [x] Ship it') // => false
 */
export function isOpenLine(row: string): boolean {
  return row.trim() !== '' && splitFinishedLine(row) === null
}

/** Finds the line that Command+Enter means. Many people press Return after a line by habit, and the
 * empty row it leaves means the line above.
 * @returns A place inside that line. It is the caret itself when nothing better is near.
 * @example lineAtCaret('Water the plants\n', 17) // => 16
 */
export function lineAtCaret(text: string, caret: number): number {
  if (rowAt(text, caret).row.trim() !== '') return caret
  const above = text.slice(0, caret).trimEnd().length
  return isOpenLine(rowAt(text, above).row) ? above : caret
}
