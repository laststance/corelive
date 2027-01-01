import type { OfflineEditorSnapshot } from '@corelive/desktop-contract/offline-workspace-v2'
import { subscribeToCaret } from '@corelive/live-editor/finished-line-checks'
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'

import type { DurableEditorStore } from './editor/DurableEditorStore'
import { canFinishAt } from './editor/editorInput'

/** The line with the caret, and what can be done with it. */
export type CaretLine =
  /** No words, or a finished line that has no record on this Mac. */
  | { kind: 'none' }
  /** Command+Enter finishes it. */
  | { kind: 'open' }
  /** Undo opens it again. */
  | { kind: 'finished'; id: string; completedAt: number }

const NO_LINE: CaretLine = { kind: 'none' }

/** Reads the line with the caret as one word, so that a moving caret draws nothing again while it stays in its line.
 * @returns `open`, the id of the record of a finished line, or an empty text.
 * @example readCaretLine(field, store) // => 'open'
 */
function readCaretLine(
  field: HTMLTextAreaElement | null,
  store: DurableEditorStore,
): string {
  if (!field) return ''
  const { value, selectionStart, selectionEnd } = field
  // With "Clear finished lines", the line has left the note, and nobody has gone on yet.
  const gone = store.finishedAndGone()
  if (gone) return gone
  if (canFinishAt(value, selectionStart, selectionEnd)) return 'open'
  // A selection can hold several lines, and Undo would open only one of them.
  if (selectionStart !== selectionEnd) return ''
  return store.completionAt(selectionStart) ?? ''
}

/**
 * Tells what can be done with the line where the caret is, for as long as the caret is there.
 *
 * {@link NativeEditor} reads it once for the save line and for the header. The time of a line that was just
 * finished is known here; main looks up every other one.
 * @param main - The open session. Its revision changes when an agent corrects a time.
 * @example const caretLine = useCaretLine(textarea, store, main) // => { kind: 'finished', id, completedAt }
 */
export function useCaretLine(
  note: RefObject<HTMLTextAreaElement | null>,
  store: DurableEditorStore,
  main: Extract<OfflineEditorSnapshot, { phase: 'ready' }>,
): CaretLine {
  const line = useSyncExternalStore(subscribeToCaret, () =>
    readCaretLine(note.current, store),
  )
  const { generation, workspace } = main
  const recent = workspace.recentUndo.find(({ id }) => id === line)
  const [read, setRead] = useState<{ id: string; completedAt: number } | null>(
    null,
  )
  const wanted = line === '' || line === 'open' ? null : line
  useEffect(() => {
    if (!wanted) return
    let isStale = false
    void store.host
      .finishedLine(generation, wanted)
      .catch(() => null)
      .then((answer) => {
        if (!isStale) setRead(answer && { id: wanted, ...answer })
      })
    return (): void => {
      isStale = true
    }
  }, [store, generation, wanted, workspace.revision])
  if (line === 'open') return { kind: 'open' }
  const known = recent ?? read
  return known && known.id === wanted
    ? { kind: 'finished', id: known.id, completedAt: known.completedAt }
    : NO_LINE
}
