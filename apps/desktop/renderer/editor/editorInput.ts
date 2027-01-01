import {
  isAtFinishedEnd,
  isOpenLine,
  lineAtCaret,
  rowAt,
  titleStartAt,
} from '@corelive/live-editor/checkbox-lines'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import {
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type CompositionEvent,
  type InputEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react'

import type { TextEditRange } from './rowIdentity'

export interface EditorSelection {
  start: number
  end: number
  direction: HTMLTextAreaElement['selectionDirection']
}

/** Tells whether Command+Enter would finish a line now, so that nothing offers it where it would not.
 * @example canFinishAt('- [x] Ship it', 13, 13) // => false
 */
export function canFinishAt(text: string, start: number, end: number): boolean {
  if (start === end)
    return isOpenLine(rowAt(text, lineAtCaret(text, start)).row)
  // A selection means each whole line that it touches, like in the store.
  const from = rowAt(text, start).start
  const last = rowAt(text, Math.max(start, end - 1))
  return text
    .slice(from, last.start + last.row.length)
    .split('\n')
    .some(isOpenLine)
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
  /** Check marks cover the "- [x] " of finished lines, so nobody can mean a click between those letters. */
  hasCheckMarks?: boolean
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
  /** Where an input method or dictation began a word right behind a finished line, without a key before it. */
  const wordStart = useRef<number | null>(null)
  /** Tells whether the next letters belong on a new line: nothing was written since the finish, and the caret is at its end. */
  const isAtNextLine = ({
    value,
    selectionStart,
    selectionEnd,
  }: HTMLTextAreaElement): boolean =>
    !options.isNotesOnly &&
    selectionStart === selectionEnd &&
    options.isAfterFinish?.() === true &&
    isAtFinishedEnd(value, selectionStart)
  /**
   * Starts a new line when somebody goes on writing at the end of a finished one.
   *
   * The caret stays there after Command+Enter. Without this, the next thing would become a part of
   * the struck line, where nothing can finish it. Someone who changed the note since then corrects
   * the line, so their letters stay in it. The browser inserts the line break itself, so that its
   * undo history and the store see it like a typed one.
   * @param field - The note, just before new letters arrive.
   * @param text - Text that goes in together with the line break.
   * @returns Whether a new line was started.
   * @example leaveFinishedLine(textarea)
   */
  const leaveFinishedLine = (
    field: HTMLTextAreaElement,
    text = '',
  ): boolean => {
    if (!isAtNextLine(field)) return false
    const { selectionStart, selectionEnd } = field
    // Without the place of the edit, rows with the same text would lose their finished mark.
    pendingEdit.current = { start: selectionStart, end: selectionEnd }
    document.execCommand('insertText', false, `\n${text}`)
    return true
  }
  /**
   * Takes a text that arrives at once and without a key, as dictation writes it.
   *
   * Behind a finished line it goes in together with its line break. Chromium then puts the caret where
   * the text alone would end, one letter too early and inside its last word, so it is moved there.
   */
  const insertDictated = (
    field: HTMLTextAreaElement,
    text: string,
    event: InputEvent<HTMLTextAreaElement>,
  ): void => {
    const end = field.selectionStart + 1 + text.length
    if (!leaveFinishedLine(field, text)) {
      capture(event)
      return
    }
    event.preventDefault()
    setTimeout(() => {
      const isThere = field.value.slice(0, end).endsWith(`\n${text}`)
      if (isThere && field.selectionStart === end - 1)
        field.setSelectionRange(end, end)
    })
  }
  const selection = (event: SyntheticEvent<HTMLTextAreaElement>): void => {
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
      onCut: capture,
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
        if (isTyped && data.length > 1) {
          insertDictated(event.currentTarget, data, event)
          return
        }
        const isLeft = isTyped && leaveFinishedLine(event.currentTarget)
        // The new line stands for the space that somebody types between two things.
        if (isLeft && data.trim() === '') event.preventDefault()
        capture(event)
      },
      onClick: (event: MouseEvent<HTMLTextAreaElement>): void => {
        if (!options.hasCheckMarks) return
        const { value, selectionStart, selectionEnd } = event.currentTarget
        const title = titleStartAt(value, selectionStart)
        // The check mark covers "- [x] ". A click on it means the line and not these letters.
        if (title !== null && selectionStart === selectionEnd)
          event.currentTarget.setSelectionRange(title, title)
      },
      onChange: (event: ChangeEvent<HTMLTextAreaElement>): void => {
        const editRange = pendingEdit.current ?? undefined
        pendingEdit.current = null
        options.onChange(event.currentTarget.value, editRange)
        selection(event)
      },
      onSelect: selection,
      onCompositionStart: ({
        currentTarget: field,
      }: CompositionEvent<HTMLTextAreaElement>): void => {
        // Dictation can start a word without a key, and nobody may change the text under it.
        wordStart.current = isAtNextLine(field) ? field.selectionStart : null
        options.onComposition?.(true)
      },
      onCompositionEnd: ({
        currentTarget: field,
      }: CompositionEvent<HTMLTextAreaElement>): void => {
        options.onComposition?.(false)
        const start = wordStart.current
        wordStart.current = null
        const caret = field.selectionStart
        // Nothing was written, or the word was taken back.
        if (start === null || caret <= start) return
        // The word is done, so it gets the new line that a typed one has from its first letter.
        field.setSelectionRange(start, start)
        pendingEdit.current = { start, end: start }
        document.execCommand('insertText', false, '\n')
        field.setSelectionRange(caret + 1, caret + 1)
      },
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
        // An input method takes this key before any letter arrives, so its new line has to be there now.
        if (event.keyCode === 229 && !event.nativeEvent.isComposing)
          leaveFinishedLine(event.currentTarget)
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
