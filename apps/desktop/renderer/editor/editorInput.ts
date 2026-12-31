import {
  isAtFinishedEnd,
  rowAt,
  splitFinishedLine,
} from '@corelive/live-editor/checkbox-lines'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import {
  keepLineMarks,
  lineMarkAt,
  type NoteChange,
} from '@corelive/live-editor/line-marks'
import {
  useEffect,
  useEffectEvent,
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type CompositionEvent,
  type InputEvent,
  type KeyboardEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react'

import { changeOf, DELETE_REACH, stepOutOfMark, stepOverMark } from './markKeys'
import type { TextEditRange } from './rowIdentity'

export interface EditorSelection {
  start: number
  end: number
  direction: HTMLTextAreaElement['selectionDirection']
}

/** Tells whether a row has words that are not finished yet.
 * @example isOpen('- [x] Ship it') // => false
 */
const isOpen = (row: string): boolean =>
  row.trim() !== '' && splitFinishedLine(row) === null

/** Finds the line that Command+Enter means. Many people press Return after a line by habit, and the
 * empty row it leaves means the line above.
 * @returns A place inside that line. It is the caret itself when nothing better is near.
 * @example lineAtCaret('Water the plants\n', 17) // => 16
 */
function lineAtCaret(text: string, caret: number): number {
  if (rowAt(text, caret).row.trim() !== '') return caret
  const above = text.slice(0, caret).trimEnd().length
  return isOpen(rowAt(text, above).row) ? above : caret
}

/** Tells whether Command+Enter would finish a line now, so that nothing offers it where it would not.
 * @example canFinishAt('- [x] Ship it', 13, 13) // => false
 */
export function canFinishAt(text: string, start: number, end: number): boolean {
  if (start === end) return isOpen(rowAt(text, lineAtCaret(text, start)).row)
  // A selection means each whole line that it touches, like in the store.
  const from = rowAt(text, start).start
  const last = rowAt(text, Math.max(start, end - 1))
  return text
    .slice(from, last.start + last.row.length)
    .split('\n')
    .some(isOpen)
}

/**
 * Shares keyboard/clipboard/IME handling and exact splice capture between both editor hosts.
 * Controllers supply the current draft and keep operation; this hook never assumes a storage API.
 * @example const { textareaProps, handleKeepLineClick } = useEditorInput(options)
 */
export function useEditorInput(options: {
  ref: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (text: string, editRange?: TextEditRange) => void
  /** @param caret - A place in the line that is meant; it can be another one than that of the caret. */
  onKeep: (textarea: HTMLTextAreaElement, caret: number) => void
  /** Command+Z was pressed. Answers whether it took back a finish; else the browser undoes typing. */
  onUndoFinish?: () => boolean
  /** Shift+Command+Z was pressed. Answers whether it finished a line again. */
  onRedoFinish?: () => boolean
  /** The category is for notes: Command+Enter writes a line break instead of keeping the line. */
  isNotesOnly?: boolean
  /** Whether nothing was typed since the last finish or since the note opened. */
  isAfterFinish?: () => boolean
  /** The note hides `- [x] ` and `- [ ] ` and shows signs beside the words, so nobody can mean a place inside them. */
  hasCheckMarks?: boolean
  /** Delete was pressed before the first word of a line with a sign. Answers whether the host opens the line itself. */
  onOpenAgain?: (rowStart: number) => boolean
  onSelection?: (selection: EditorSelection) => void
  onComposition?: (composing: boolean) => void
}) {
  const pendingEdit = useRef<TextEditRange | null>(null)
  const capture = (
    event:
      ClipboardEvent<HTMLTextAreaElement> | InputEvent<HTMLTextAreaElement>,
  ): void => {
    pendingEdit.current = {
      start: event.currentTarget.selectionStart,
      end: event.currentTarget.selectionEnd,
    }
  }
  /**
   * Starts a new line when somebody goes on writing at the end of a finished one.
   *
   * The caret stays there after Command+Enter. Without this, the next thing would become a part of
   * the struck line, where nothing can finish it. Someone who changed the note since then corrects
   * the line, so their letters stay in it. The browser inserts the line break itself, so that its
   * undo history and the store see it like a typed one.
   * @param field - The note, just before new letters arrive.
   * @returns Whether a new line was started.
   * @example leaveFinishedLine(textarea)
   */
  const leaveFinishedLine = (field: HTMLTextAreaElement): boolean => {
    const { value, selectionStart, selectionEnd } = field
    if (
      options.isNotesOnly ||
      selectionStart !== selectionEnd ||
      !options.isAfterFinish?.()
    )
      return false
    if (!isAtFinishedEnd(value, selectionStart)) return false
    // Without the place of the edit, rows with the same text would lose their finished mark.
    pendingEdit.current = { start: selectionStart, end: selectionEnd }
    document.execCommand('insertText', false, '\n')
    return true
  }
  /** Keeps a change away from the hidden characters; it only moves the selection, so the browser can still undo it.
   * @returns False when nothing is left to do for the browser.
   */
  const spareLineMarks = (
    field: HTMLTextAreaElement,
    change: NoteChange,
    inputType = '',
  ): boolean => {
    const { value, selectionStart: caret, selectionEnd } = field
    const isCollapsed = caret === selectionEnd
    const own = lineMarkAt(value, caret)
    const reach = isCollapsed ? DELETE_REACH[inputType] : undefined
    if (isCollapsed && caret === own?.end) {
      // Swapping two letters here would pull one out of the mark.
      if (inputType === 'insertTranspose') return false
      if (reach?.[0] === 'backward') {
        if (own.isFinished && options.onOpenAgain?.(own.start)) return false
        field.setSelectionRange(own.start, own.end)
        pendingEdit.current = { start: own.start, end: own.end }
        return true
      }
    }
    // Only the browser knows how far a word or a wrapped row goes.
    if (reach) getSelection()?.modify?.('extend', reach[0], reach[1])
    const { selectionStart: from, selectionEnd: to } = field
    const { start, end, kept } = keepLineMarks(value, from, to, change)
    if (start === from && end === to) {
      if (reach) {
        field.setSelectionRange(caret, caret)
        // Without the place of the edit, rows with the same text would lose their finished mark.
        pendingEdit.current = { start, end }
      }
      return true
    }
    field.setSelectionRange(start, end)
    pendingEdit.current = { start, end }
    if (kept !== '') {
      // The browser can only change one range, so what nobody chose in it comes back as a step of its own.
      document.execCommand('insertText', false, kept)
      field.setSelectionRange(start, start)
      pendingEdit.current = { start, end: start }
      return change !== 'delete'
    }
    // A mark at the edge of the note leaves nothing to delete.
    return change !== 'delete' || start !== end
  }
  /** An input method takes its first key before any letter arrives, so the place for its word has to be right by then. */
  const startComposing = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.keyCode !== 229 || event.nativeEvent.isComposing) return
    if (!leaveFinishedLine(event.currentTarget) && options.hasCheckMarks)
      spareLineMarks(event.currentTarget, 'insert')
  }
  const onNativeBeforeInput = useEffectEvent((event: globalThis.InputEvent) => {
    const field = options.ref.current
    if (!field || !options.hasCheckMarks) return
    const change = changeOf(event)
    if (change && !spareLineMarks(field, change, event.inputType))
      event.preventDefault()
  })
  const { ref } = options
  useEffect(() => {
    const field = ref.current
    // React's own event has no name for the change and never comes for a delete.
    field?.addEventListener('beforeinput', onNativeBeforeInput)
    return (): void =>
      field?.removeEventListener('beforeinput', onNativeBeforeInput)
  }, [ref])
  const selection = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
    // React also tells this while a key goes down, when the browser has not moved the caret yet.
    if (options.hasCheckMarks && event.nativeEvent.type !== 'keydown')
      stepOutOfMark(event.currentTarget)
    options.onSelection?.({
      start: event.currentTarget.selectionStart,
      end: event.currentTarget.selectionEnd,
      direction: event.currentTarget.selectionDirection,
    })
  }
  const handleKeepLineClick = (): void => {
    const textarea = options.ref.current
    if (!textarea) return
    const { value, selectionStart } = textarea
    options.onKeep(textarea, lineAtCaret(value, selectionStart))
    textarea.focus()
  }
  return {
    handleKeepLineClick,
    textareaProps: {
      ref: options.ref,
      value: options.value,
      onPaste: (event: ClipboardEvent<HTMLTextAreaElement>): void => {
        // A picture on the clipboard writes nothing into the note.
        if (event.clipboardData.getData('text/plain') !== '')
          leaveFinishedLine(event.currentTarget)
        capture(event)
      },
      onCut: (event: ClipboardEvent<HTMLTextAreaElement>): void => {
        // The browser copies the selection only after this, so the clipboard gets what goes away.
        if (options.hasCheckMarks) spareLineMarks(event.currentTarget, 'cut')
        capture(event)
      },
      onDrop: (): void => {
        pendingEdit.current = null
      },
      onBeforeInput: (event: InputEvent<HTMLTextAreaElement>): void => {
        const { data } = event
        const isTyped =
          !isEditorComposing(event) &&
          typeof data === 'string' &&
          data !== '' &&
          !data.startsWith('\n')
        const isLeft = isTyped && leaveFinishedLine(event.currentTarget)
        // The new line stands for the space that somebody types between two things.
        if (isLeft && data.trim() === '') event.preventDefault()
        capture(event)
      },
      // The browser reports a caret that a click moved only after this.
      onClick: selection,
      onChange: (event: ChangeEvent<HTMLTextAreaElement>): void => {
        const editRange = pendingEdit.current ?? undefined
        pendingEdit.current = null
        options.onChange(event.currentTarget.value, editRange)
        selection(event)
      },
      onSelect: selection,
      onCompositionStart: (): void => options.onComposition?.(true),
      onCompositionEnd: (_event: CompositionEvent<HTMLTextAreaElement>): void =>
        options.onComposition?.(false),
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>): void => {
        if (
          event.key.toLowerCase() === 'z' &&
          event.metaKey &&
          !isEditorComposing(event) &&
          (event.shiftKey ? options.onRedoFinish : options.onUndoFinish)?.()
        ) {
          event.preventDefault()
          return
        }
        if (options.hasCheckMarks) stepOverMark(event)
        startComposing(event)
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) {
          pendingEdit.current = {
            start: event.currentTarget.selectionStart,
            end: event.currentTarget.selectionEnd,
          }
          return
        }
        pendingEdit.current = null
        if (isEditorComposing(event)) return
        event.preventDefault()
        if (options.isNotesOnly) {
          // Without the place of the edit, rows with the same text would lose their finished mark.
          pendingEdit.current = {
            start: event.currentTarget.selectionStart,
            end: event.currentTarget.selectionEnd,
          }
          // The browser's own insert fires the input events and stays in its undo history.
          document.execCommand('insertText', false, '\n')
          // Unlike a pressed Enter, that insert does not scroll to the caret; taking the focus again does.
          event.currentTarget.blur()
          event.currentTarget.focus()
          return
        }
        // A key that is held down asked for one line, and not for all the lines above it.
        if (event.repeat) return
        const { value, selectionStart } = event.currentTarget
        options.onKeep(event.currentTarget, lineAtCaret(value, selectionStart))
      },
    },
  }
}
