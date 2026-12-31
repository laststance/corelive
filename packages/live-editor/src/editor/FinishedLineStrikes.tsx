'use client'
import * as React from 'react'

import { FieldMirror, type FieldTextProps } from './FieldMirror'
import { splitFinishedLine } from './liveEditorUtils'
import { readCodeBlocks } from './markdownRuns'

/** Strike drawn over a finished title only; the token keeps every theme correct. */
const FINISHED_TITLE_STRIKE_STYLE: React.CSSProperties = {
  textDecorationLine: 'line-through',
  textDecorationColor: 'var(--muted-foreground)',
}

/**
 * Draws a hairline strike over the title of every finished (`- [x]`) row, on top of the
 * writing field, without touching the field itself. The text is transparent and the layer
 * ignores the pointer, so typing, IME composition, selection and the caret stay native.
 * Rendered by {@link SharedEditorSurface} as the field's sibling when keep mode is on.
 *
 * @param props - The field's value and text metrics.
 * @returns An aria-hidden decoration layer.
 * @example
 * <FinishedLineStrikes text={value} paddingClassName="p-3" fontClassName="font-sans" fontStyle={{ fontSize: '16px', lineHeight: 1.6 }} />
 */
export function FinishedLineStrikes({
  isMarkdown,
  strikeWidthPx = 1,
  ...props
}: FieldTextProps & {
  /** A category for notes, where a code block shows its text as it is. */
  isMarkdown: boolean
  /** The start page shows larger text, where the hairline of the app would be hard to see. */
  strikeWidthPx?: number
}) {
  return (
    <FieldMirror {...props} data-finished-line-strikes>
      {toMirrorRuns(props.text, isMarkdown).map((run, index) =>
        // Plain runs only hold struck titles in place; they stay transparent and undecorated.
        run.isStruck ? (
          <span
            key={index}
            data-finished-title
            style={{
              ...FINISHED_TITLE_STRIKE_STYLE,
              textDecorationThickness: `${strikeWidthPx}px`,
            }}
          >
            {run.text}
          </span>
        ) : (
          <React.Fragment key={index}>{run.text}</React.Fragment>
        ),
      )}
    </FieldMirror>
  )
}

/** One stretch of mirrored text: either a struck finished title or the plain text before it. */
type MirrorRun = Readonly<{ text: string; isStruck: boolean }>

/**
 * Turns the note into the fewest mirrored runs for {@link FinishedLineStrikes}.
 * Unstruck rows merge into one plain run, and text after the last finished title is dropped
 * because later text never moves earlier glyphs; DOM size follows finished rows, not note length.
 * @param text - The field's current value.
 * @param isMarkdown - Whether lines in code blocks stay as they are.
 * @returns
 * - Finished rows present: plain and struck runs alternating, ending at the last struck title
 * - No finished row: an empty list, so nothing is mirrored
 * @example
 * toMirrorRuns('Idea\n- [x] Ship it  \nLater')
 * // → [{ text: 'Idea\n- [x] ', isStruck: false }, { text: 'Ship it', isStruck: true }]
 */
function toMirrorRuns(text: string, isMarkdown: boolean): MirrorRun[] {
  const runs: MirrorRun[] = []
  let plainText = ''
  const rows = text.split('\n')
  const blocks = isMarkdown ? readCodeBlocks(rows) : []
  for (const [index, row] of rows.entries()) {
    const finished = blocks[index]?.isCode ? null : splitFinishedLine(row)
    const newline = index < rows.length - 1 ? '\n' : ''
    // Unfinished rows only extend the plain run so the next title lands on its own line.
    if (!finished) {
      plainText += row + newline
      continue
    }
    runs.push(
      { text: plainText + finished.prefix, isStruck: false },
      { text: finished.title, isStruck: true },
    )
    plainText = finished.trailing + newline
  }
  return runs
}
