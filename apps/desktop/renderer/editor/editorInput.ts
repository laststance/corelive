import {
  isOpenLine,
  lineAtCaret,
  rowAt,
  startsNextLine,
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
  /** Whether nothing happened since a line was finished, not even a move of the caret. */
  isJustFinished?: () => boolean
  /** Whether the line at this caret is the last thing that changed, and the caret has not left it since. */
  isCorrecting?: (caret: number) => boolean
  /** Whether the caret stands behind a line whose finish is still being saved. */
  isFinishing?: (caret: number) => boolean
  /** The note hides `- [x] ` and `- [ ] ` and shows signs beside the words, so nobody can mean a place inside them. */
  hasCheckMarks?: boolean
  /** Delete was pressed before the first word of a line with a sign. Answers whether the host opens the line itself. */
  onOpenAgain?: (rowStart: number) => boolean
  onSelection?: (selection: EditorSelection) => void
  onComposition?: (composing: boolean) => void
}) {
  const pendingEdit = useRef<TextEditRange | null>(null)
  /** Moves the caret behind a text that came without a key, where the browser left it inside. */
  const settleCaret = useRef<(() => void) | null>(null)
  /** Where the caret stood when the browser began to insert. It works out the place behind a text from there. */
  const measuredCaret = useRef<number | null>(null)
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
   * Finds where a new line begins when somebody goes on writing behind a finished one.
   *
   * The caret stays there after Command+Enter. Without it, the next thing would become a part of the struck line, where
   * nothing can finish it. Someone who changed the note since then corrects the line, so their letters stay in it.
   * @returns The end of the finished line, or null where the letters belong to the place of the caret.
   * @example const place = findNextLine(field)
   */
  const findNextLine = (field: HTMLTextAreaElement): number | null => {
    const { value, selectionStart: from, selectionEnd } = field
    if (options.isNotesOnly || from !== selectionEnd) return null
    const { row, start } = rowAt(value, from)
    const rowEnd = start + row.length
    const isDone =
      lineMarkAt(value, from)?.isFinished === true ||
      options.isFinishing?.(rowEnd) === true
    // Command+Return works anywhere in a line, and the next thing belongs below it.
    const caret = isDone && options.isJustFinished?.() ? rowEnd : from
    if (options.isFinishing?.(caret)) return caret
    const isAfterFinish = options.isAfterFinish?.() === true
    if (!isAfterFinish && options.isCorrecting?.(caret)) return null
    return startsNextLine(value, caret, isAfterFinish ? caret : null)
      ? caret
      : null
  }
  /**
   * Starts a new line when somebody goes on writing at the end of a finished one. The browser inserts the line break
   * itself, so that its undo history and the store see it like a typed one.
   * @param field - The note, just before new letters arrive.
   * @param text - Text that goes in together with the line break.
   * @param length - How many letters come now, for a note that is almost full.
   * @returns The end of the finished line that it left, or null.
   * @example leaveFinishedLine(textarea)
   */
  const leaveFinishedLine = (
    field: HTMLTextAreaElement,
    text = '',
    length = text.length || 1,
  ): number | null => {
    const place = findNextLine(field)
    // In a full note, the line break would take the last place away from the letters.
    const hasRoom =
      field.maxLength < 0 || field.maxLength - field.value.length > length
    if (place === null || !hasRoom) return null
    if (place !== field.selectionStart) field.setSelectionRange(place, place)
    // Without the place of the edit, rows with the same text would lose their finished mark.
    pendingEdit.current = { start: place, end: place }
    document.execCommand('insertText', false, `\n${text}`)
    return place
  }
  /**
   * Takes typed letters, or a text that arrives at once and without a key, as dictation writes it.
   *
   * Behind a finished line, such a text goes in together with its line break. For one without a key, Chromium works out
   * the place of the caret before anything here runs, so a caret that was moved since ends inside a word. It moves on
   * right after, or before the next letter when that one comes first.
   * @param event - Just before the browser inserts the text.
   * @param text - The letters.
   * @param measured - Where the caret stood for the browser.
   */
  const insertLetters = (
    event: InputEvent<HTMLTextAreaElement>,
    text: string,
    measured: number,
  ): void => {
    const field = event.currentTarget
    const { value, selectionStart, selectionEnd } = field
    const isWhole = text.length > 1
    const place = text.startsWith('\n')
      ? null
      : leaveFinishedLine(field, isWhole ? text : '', text.length)
    const isLeft = place !== null
    // The new line stands for the space that somebody types between two things.
    if (isLeft && (isWhole || text.trim() === '')) event.preventDefault()
    else capture(event)
    const start = isLeft ? place + 1 : selectionStart
    if (start === measured) return
    const chosen = selectionEnd - selectionStart
    const length = value.length - chosen + text.length + (isLeft ? 1 : 0)
    const settle = (): void => {
      if (settleCaret.current !== settle) return
      settleCaret.current = null
      // The line above can have got its mark by now.
      const grown = field.value.length - length
      const caret = field.selectionStart
      const stray = measured + text.length
      const end = caret + start - measured
      // Whoever moved the caret or selected something meanwhile keeps it.
      const isInside =
        caret === field.selectionEnd &&
        (caret === stray || caret === stray + grown) &&
        field.value.slice(0, end).endsWith(text)
      if (isInside) field.setSelectionRange(end, end)
    }
    settleCaret.current = settle
    setTimeout(settle)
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
        // Without words there is no line to open.
        const { row, start: rowStart } = rowAt(value, caret)
        const hasWords = own.end < rowStart + row.length
        if (own.isFinished && hasWords && options.onOpenAgain?.(own.start))
          return false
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
  /** Makes the place for a composed word right, before any letter of it arrives. */
  const prepareToCompose = (field: HTMLTextAreaElement): void => {
    settleCaret.current?.()
    if (leaveFinishedLine(field) === null && options.hasCheckMarks)
      spareLineMarks(field, 'insert')
  }
  /** An input method takes its first key long before it begins to compose. */
  const startComposing = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.keyCode !== 229 || event.nativeEvent.isComposing) return
    prepareToCompose(event.currentTarget)
  }
  const onNativeBeforeInput = useEffectEvent((event: globalThis.InputEvent) => {
    const field = options.ref.current
    measuredCaret.current = field?.selectionStart ?? null
    settleCaret.current?.()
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
  /** VoiceOver and dictation move the caret without a key or the mouse, which React does not tell. */
  const onSelectionChange = useEffectEvent((): void => {
    const field = options.ref.current
    if (!field || document.activeElement !== field) return
    options.onSelection?.({
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection,
    })
  })
  useEffect(() => {
    document.addEventListener('selectionchange', onSelectionChange)
    return (): void =>
      document.removeEventListener('selectionchange', onSelectionChange)
  }, [])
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
        settleCaret.current?.()
        // A picture on the clipboard writes nothing into the note, and a text can bring its own line break.
        const pasted = event.clipboardData.getData('text/plain')
        if (/^[^\r\n]/.test(pasted))
          leaveFinishedLine(event.currentTarget, '', pasted.length)
        capture(event)
      },
      onCut: capture,
      onDrop: (): void => {
        pendingEdit.current = null
      },
      onBeforeInput: (event: InputEvent<HTMLTextAreaElement>): void => {
        const { data, currentTarget: field } = event
        const measured = measuredCaret.current ?? field.selectionStart
        measuredCaret.current = null
        settleCaret.current?.()
        if (isEditorComposing(event) || typeof data !== 'string' || data === '')
          capture(event)
        else insertLetters(event, data, measured)
      },
      onMouseDown: (): void => settleCaret.current?.(),
      // The browser reports a caret that a click moved only after this.
      onClick: selection,
      onChange: (event: ChangeEvent<HTMLTextAreaElement>): void => {
        const { inputType = '' } = event.nativeEvent as globalThis.InputEvent
        // The browser takes a step back where it was made, and not at the caret.
        const isStep = inputType.startsWith('history')
        const editRange = isStep
          ? undefined
          : (pendingEdit.current ?? undefined)
        pendingEdit.current = null
        options.onChange(event.currentTarget.value, editRange)
        selection(event)
      },
      onSelect: selection,
      onCompositionStart: (
        event: CompositionEvent<HTMLTextAreaElement>,
      ): void => {
        // Dictation can start a word without a key. The browser puts its letters where the caret is after this.
        prepareToCompose(event.currentTarget)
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
