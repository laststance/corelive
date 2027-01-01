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

/** How many letters a note has to have free before a line that is still being finished gets a new line below it.
 * Its mark comes later, and letters that take its place would make a note that cannot be saved. Nobody writes or
 * pastes this many in the moment before the answer. */
const ROOM_BEFORE_ANSWER = 10_000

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
  /** Whether the line that ends at the caret is being finished. Its mark comes with the answer. */
  isFinishingAt?: (caret: number) => boolean
  /** Check marks cover the "- [x] " of finished lines, so nobody can mean a click between those letters. */
  hasCheckMarks?: boolean
  onSelection?: (selection: EditorSelection) => void
  onComposition?: (composing: boolean) => void
}) {
  const pendingEdit = useRef<TextEditRange | null>(null)
  /** Moves the caret behind a dictated text where the browser left it inside, and tells whether it did. */
  const settleCaret = useRef<(() => boolean) | null>(null)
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
   * @param length - How many letters come behind the line break; an input method does not tell it before.
   * @param whole - Text that goes in together with the line break.
   * @returns
   * - `new-line`: the line break is there
   * - `no-room`: the letters and their line break do not fit, so the note has to stay as it is
   * - `same-line`: the letters go where the caret is
   * @example if (leaveFinishedLine(textarea, 1) === 'no-room') event.preventDefault()
   */
  const leaveFinishedLine = (
    field: HTMLTextAreaElement,
    length = 0,
    whole = '',
  ): 'new-line' | 'no-room' | 'same-line' => {
    const { value, selectionStart, selectionEnd, maxLength } = field
    if (options.isNotesOnly || selectionStart !== selectionEnd)
      return 'same-line'
    const isFinishing = options.isFinishingAt?.(selectionStart) === true
    const isFinished =
      options.isAfterFinish?.() === true &&
      isAtFinishedEnd(value, selectionStart)
    const free = maxLength < 0 ? Infinity : maxLength - value.length - length
    // A line with its mark takes no more room. Before the mark comes, a text without a key stays in the line: the
    // mark would move it away from the place where its caret is set right.
    const canBreakEarly =
      isFinishing && whole === '' && free >= ROOM_BEFORE_ANSWER
    if (!isFinished && !canBreakEarly) return 'same-line'
    if (free < 1) return 'no-room'
    // Without the place of the edit, rows with the same text would lose their finished mark.
    pendingEdit.current = { start: selectionStart, end: selectionEnd }
    document.execCommand('insertText', false, `\n${whole}`)
    return 'new-line'
  }
  /**
   * Takes typed letters, or a text that arrives at once and without a key, as dictation writes it.
   *
   * Behind a finished line, such a text goes in together with its line break. For one without a key,
   * Chromium measures the place of the caret before this runs, so it leaves the caret one letter too
   * early and inside the last word. The caret moves on right after, or before the next letter when that
   * one comes first.
   * @param event - Just before the browser inserts the text.
   * @param text - The letters.
   * @param hasMoved - The caret has just moved behind the text before this one. Its place after this text was measured before that.
   */
  const insertLetters = (
    event: InputEvent<HTMLTextAreaElement>,
    text: string,
    hasMoved: boolean,
  ): void => {
    const field = event.currentTarget
    const start = field.selectionStart
    const isWhole = text.length > 1
    // The new line stands for the space that somebody types between two things. Before the answer it can still
    // become one line again, so the space stays.
    const isBreakOnly =
      text.trim() === '' && options.isFinishingAt?.(start) !== true
    const place = leaveFinishedLine(
      field,
      isBreakOnly && !isWhole ? 0 : text.length,
      isWhole ? text : '',
    )
    if (place === 'no-room') {
      event.preventDefault()
      return
    }
    const isLeft = place === 'new-line'
    if (isLeft && (isWhole || isBreakOnly)) event.preventDefault()
    else capture(event)
    if (!isLeft && !hasMoved) return
    const end = start + text.length + (isLeft ? 1 : 0)
    const settle = (): boolean => {
      if (settleCaret.current !== settle) return false
      settleCaret.current = null
      const { value, selectionStart, selectionEnd } = field
      // Whoever moved the caret or selected something meanwhile keeps it.
      const isInside =
        selectionStart === end - 1 &&
        selectionEnd === end - 1 &&
        value.slice(0, end).endsWith(text)
      if (isInside) field.setSelectionRange(end, end)
      return isInside
    }
    settleCaret.current = settle
    setTimeout(settle)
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
  /** Puts the caret on an empty line at the end of the note, for File ▸ New Line. */
  const startNewLine = (): void => {
    const field = options.ref.current
    if (!field) return
    const end = field.value.length
    field.focus()
    field.setSelectionRange(end, end)
    if (rowAt(field.value, end).row !== '') {
      // Without the place of the edit, rows with the same text would lose their finished mark.
      pendingEdit.current = { start: end, end }
      // The browser's own insert stays in its undo history, like a typed Return.
      document.execCommand('insertText', false, '\n')
    }
    field.scrollTo({ top: field.scrollHeight })
  }
  return {
    handleKeepLineClick,
    startNewLine,
    textareaProps: {
      ref: options.ref,
      value: options.value,
      onPaste: (event: ClipboardEvent<HTMLTextAreaElement>): void => {
        settleCaret.current?.()
        const field = event.currentTarget
        // A picture on the clipboard writes nothing into the note.
        // The field takes the line break of Windows as one letter.
        const text = event.clipboardData
          .getData('text/plain')
          .replaceAll('\r\n', '\n')
        // Before the answer, a text with a line break of its own begins the new line itself.
        const hasBreak =
          text.startsWith('\n') &&
          options.isFinishingAt?.(field.selectionStart) === true
        if (
          text !== '' &&
          !hasBreak &&
          leaveFinishedLine(field, text.length) === 'no-room'
        ) {
          event.preventDefault()
          return
        }
        capture(event)
      },
      onCut: capture,
      onDrop: (): void => {
        pendingEdit.current = null
      },
      onBeforeInput: (event: InputEvent<HTMLTextAreaElement>): void => {
        const { data } = event
        const hasMoved = settleCaret.current?.() === true
        const isTyped =
          !isEditorComposing(event) &&
          typeof data === 'string' &&
          data !== '' &&
          (hasMoved || !data.startsWith('\n'))
        if (isTyped) insertLetters(event, data, hasMoved)
        else capture(event)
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
        const { inputType } = event.nativeEvent as globalThis.InputEvent
        const isHistory =
          inputType === 'historyUndo' || inputType === 'historyRedo'
        options.onChange(
          event.currentTarget.value,
          editRange && isHistory ? { ...editRange, isHistory } : editRange,
        )
        selection(event)
      },
      onSelect: selection,
      onCompositionStart: (
        event: CompositionEvent<HTMLTextAreaElement>,
      ): void => {
        settleCaret.current?.()
        // Dictation can start a word without a key. The browser puts its letters where the caret is after this.
        leaveFinishedLine(event.currentTarget)
        options.onComposition?.(true)
      },
      onCompositionEnd: (_event: CompositionEvent<HTMLTextAreaElement>): void =>
        options.onComposition?.(false),
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>): void => {
        settleCaret.current?.()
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
