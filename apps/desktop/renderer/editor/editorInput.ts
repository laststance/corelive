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

import {
  markPlainLineCompleted,
  parseCheckboxLine,
  setCheckboxStateAtLine,
  splitFinishedLine,
} from './liveEditorUtils'
import type { TextEditRange } from './rowIdentity'

export interface EditorSelection {
  start: number
  end: number
  direction: HTMLTextAreaElement['selectionDirection']
}

/** Recognizes composition on both React and native popup events, including Safari's 229 sentinel.
 * @example if (isEditorComposing(event)) return
 */
export function isEditorComposing(event: {
  nativeEvent?: { isComposing?: boolean }
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return (
    event.nativeEvent?.isComposing === true ||
    event.isComposing === true ||
    event.keyCode === 229
  )
}

/** Describes the exact caret occurrence to keep without mutating writing or contacting a host.
 * Web and bundled controllers share this command interpretation; each host owns acknowledgement.
 * @example const intent = getKeepLineIntent('Write one thing', 3)
 */
export function getKeepLineIntent(text: string, caret: number) {
  const lineIndex = text.slice(0, caret).split('\n').length - 1
  const rawText = text.split('\n')[lineIndex]
  if (rawText === undefined) return null
  const checkbox = parseCheckboxLine(rawText, lineIndex)
  if (checkbox)
    return {
      kind: checkbox.checked ? ('checked' as const) : ('unchecked' as const),
      lineIndex,
      rawText,
      title: checkbox.title,
      completedText: checkbox.checked
        ? text
        : setCheckboxStateAtLine(text, lineIndex, true),
    }
  const plain = markPlainLineCompleted(text, lineIndex)
  return plain
    ? {
        kind: 'plain' as const,
        lineIndex,
        rawText,
        title: plain.title,
        completedText: plain.text,
      }
    : null
}

/** Finds the row that holds the caret, with where it starts.
 * @example rowAt('One\nTwo', 5) // => { row: 'Two', start: 4 }
 */
function rowAt(text: string, caret: number): { row: string; start: number } {
  const start = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1
  const end = text.indexOf('\n', caret)
  return { row: text.slice(start, end < 0 ? undefined : end), start }
}

/** Finds where the words of a finished line start when the caret is inside its `- [x] `.
 * @returns The place, or null for every other caret.
 * @example titleStartAt('- [x] Ship it', 3) // => 6
 */
function titleStartAt(text: string, caret: number): number | null {
  const { row, start } = rowAt(text, caret)
  const prefix = splitFinishedLine(row)?.prefix.length ?? 0
  return caret < start + prefix ? start + prefix : null
}

/**
 * Starts a new line when somebody goes on writing at the end of a finished one.
 *
 * The caret stays there after Command+Enter. Without this, the next thing would become a part of
 * the struck line, where nothing can finish it. The browser inserts the line break itself, so that
 * its undo history and the store see it like a typed one.
 * @param field - The note, just before new letters arrive.
 * @param isNotesOnly - A category for notes has no finished lines.
 * @example leaveFinishedLine(textarea)
 */
function leaveFinishedLine(
  field: HTMLTextAreaElement,
  isNotesOnly = false,
): void {
  const { value, selectionStart, selectionEnd } = field
  if (isNotesOnly || selectionStart !== selectionEnd) return
  const { row, start } = rowAt(value, selectionStart)
  if (selectionStart === start + row.length && splitFinishedLine(row))
    document.execCommand('insertText', false, '\n')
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
  onKeep: (textarea: HTMLTextAreaElement) => void
  /** Command+Z was pressed. Answers whether it took back a finish; else the browser undoes typing. */
  onUndoFinish?: () => boolean
  /** Shift+Command+Z was pressed. Answers whether it finished a line again. */
  onRedoFinish?: () => boolean
  /** The category is for notes: Command+Enter writes a line break instead of keeping the line. */
  isNotesOnly?: boolean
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
    options.onKeep(textarea)
    textarea.focus()
  }
  return {
    handleKeepLineClick,
    textareaProps: {
      ref: options.ref,
      value: options.value,
      onPaste: (event: ClipboardEvent<HTMLTextAreaElement>): void => {
        leaveFinishedLine(event.currentTarget, options.isNotesOnly)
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
          data.trim() !== '' &&
          !data.startsWith('\n')
        if (isTyped) leaveFinishedLine(event.currentTarget, options.isNotesOnly)
        capture(event)
      },
      onClick: (event: MouseEvent<HTMLTextAreaElement>): void => {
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
        // An input method takes this key before any letter arrives, so its new line has to be there now.
        if (event.keyCode === 229 && !event.nativeEvent.isComposing)
          leaveFinishedLine(event.currentTarget, options.isNotesOnly)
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
        options.onKeep(event.currentTarget)
      },
    },
  }
}
