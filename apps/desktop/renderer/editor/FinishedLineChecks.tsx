'use client'
import { splitFinishedLine } from '@corelive/live-editor/checkbox-lines'
import {
  FieldMirror,
  type FieldTextProps,
} from '@corelive/live-editor/field-mirror'
import { useSyncExternalStore, type ReactNode } from 'react'

import { rowAt } from './editorInput'

/** Tells a layer that the caret moved; typing moves it too.
 * @example const stop = subscribeToCaret(() => render())
 */
function subscribeToCaret(onChange: () => void): () => void {
  document.addEventListener('selectionchange', onChange)
  return (): void => document.removeEventListener('selectionchange', onChange)
}

/** Finds the finished line whose `- [x] ` holds the caret.
 * It answers with one number for all other places, so a moving caret does not draw the marks again.
 * @returns Where that line starts in the note, or -1.
 * @example readMarkAtCaret() // => 0 with the caret behind the bracket of "- [x] Ship it"
 */
function readMarkAtCaret(): number {
  const field = document.activeElement
  if (!(field instanceof HTMLTextAreaElement)) return -1
  const { value, selectionStart: caret } = field
  const { row, start } = rowAt(value, caret)
  const indent = row.length - row.trimStart().length
  const markEnd = splitFinishedLine(row)?.prefix.length ?? 0
  return caret > start + indent && caret < start + markEnd ? start : -1
}

/**
 * Shows a check mark where a finished line has `- [x]`, so nobody has to know Markdown.
 *
 * The text and the file keep `- [x]`. The mark only covers it, at the same width, and steps aside
 * while the caret is inside it, so that it can still be edited. It is a mark and not a control: the
 * pointer goes through it, to the text below.
 * {@link SharedEditorSurface} puts it beside {@link FinishedLineStrikes}, for the same lines.
 * @param props - The field's value and text metrics.
 * @example <FinishedLineChecks text="- [x] Ship it" paddingClassName="p-3" fontClassName="font-sans" fontStyle={style} />
 */
export function FinishedLineChecks(props: FieldTextProps) {
  const openMark = useSyncExternalStore(subscribeToCaret, readMarkAtCaret)
  const runs: ReactNode[] = []
  let plainText = ''
  let offset = 0
  for (const row of props.text.split('\n')) {
    const finished = splitFinishedLine(row)
    const start = offset
    offset += row.length + 1
    const indent = row.length - row.trimStart().length
    if (!finished || start === openMark) {
      plainText += `${row}\n`
      continue
    }
    runs.push(
      plainText + finished.prefix.slice(0, indent),
      <span
        key={start}
        data-finished-check
        className="relative bg-background text-transparent"
      >
        {finished.prefix.slice(indent)}
        <svg
          viewBox="0 0 16 16"
          className="absolute right-[0.4em] top-1/2 size-[1em] -translate-y-1/2 fill-none stroke-muted-foreground"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 8.5 6.5 12 13 4.5" />
        </svg>
      </span>,
    )
    plainText = `${row.slice(finished.prefix.length)}\n`
  }
  return (
    <FieldMirror {...props} data-finished-line-checks>
      {runs}
    </FieldMirror>
  )
}
