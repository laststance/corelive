'use client'
import type { ReactNode } from 'react'

import { cn } from '../cn'

import { FieldMirror, type FieldTextProps } from './FieldMirror'
import { readLineMark } from './lineMarks'

/** Tells a layer that the caret moved; typing moves it too.
 * @example const stop = subscribeToCaret(() => render())
 */
export function subscribeToCaret(onChange: () => void): () => void {
  document.addEventListener('selectionchange', onChange)
  return (): void => document.removeEventListener('selectionchange', onChange)
}

/**
 * Draws the sign that stands for `- [x] ` or `- [ ] `: a check mark, or an empty box.
 * {@link FinishedLineChecks} draws it for a note, and the website in its pictures.
 * @example <LineSign isFinished className="size-4" />
 */
export function LineSign({
  isFinished,
  className,
}: {
  isFinished: boolean
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn('fill-none stroke-current', className)}
      strokeWidth={isFinished ? 1.75 : 1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {isFinished ? (
        <path d="M3 8.5 6.5 12 13 4.5" />
      ) : (
        <rect x="2.5" y="2.5" width="11" height="11" rx="3" />
      )}
    </svg>
  )
}

/** Where a sign stands: in the margin of the note, 24px wide and as high as its row, so that it is easy to press. */
const SIGN_PLACE_CLASS =
  'absolute right-full top-1/2 flex h-[1.5em] w-6 -translate-y-1/2 items-center justify-center text-muted-foreground'
/** As large as the letters, and never wider than the margin. */
const SIGN_SIZE_CLASS = 'size-[1em] max-h-4 max-w-4'

/**
 * Shows a check mark beside each finished line and a box beside each `- [ ] `, so nobody has to know Markdown.
 *
 * The text and the file keep the characters. `line-marks.css` gives them no width, so the words of a line
 * stand at the same place before and after it is finished, and its sign hangs in the margin left of them.
 * LiveEditor and the note on the start page of the website put it beside {@link FinishedLineStrikes}.
 * The field needs 24px of space at its left.
 * @param onPress - Gets the row, counted from 0. Without it the signs are only pictures.
 * @param props - The field's value and text metrics.
 * @example <FinishedLineChecks text="- [x] Ship it" paddingClassName="p-6" fontClassName="line-marks font-sans" fontStyle={style} />
 */
export function FinishedLineChecks({
  onPress,
  ...props
}: FieldTextProps & { onPress?: (rowIndex: number) => void }) {
  const runs: ReactNode[] = []
  let plainText = ''
  for (const [index, row] of props.text.split('\n').entries()) {
    const mark = readLineMark(row)
    if (!mark) {
      plainText += `${row}\n`
      continue
    }
    const { start, end, isFinished } = mark
    const words = row.slice(end)
    const name = isFinished ? 'Open the line again' : 'Finish the line'
    const sign = (
      <LineSign isFinished={isFinished} className={SIGN_SIZE_CLASS} />
    )
    runs.push(
      <span key={`before-${index}`} aria-hidden="true">
        {plainText + row.slice(0, start)}
      </span>,
      <span
        key={index}
        className="relative"
        {...(isFinished ? { 'data-finished-check': true } : {})}
      >
        <span aria-hidden="true">{row.slice(start, end)}</span>
        {onPress ? (
          <button
            type="button"
            // The keys for it are in the note, so a list of lines is one stop for the Tab key.
            tabIndex={-1}
            aria-label={`${name}: ${words}`}
            title={name}
            className={cn(
              SIGN_PLACE_CLASS,
              'pointer-events-auto rounded hover:bg-accent hover:text-foreground',
            )}
            // The caret and the focus stay in the note.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPress(index)}
          >
            {sign}
          </button>
        ) : (
          <span className={SIGN_PLACE_CLASS}>{sign}</span>
        )}
      </span>,
    )
    plainText = `${words}\n`
  }
  return (
    <FieldMirror
      {...props}
      hasControls={onPress !== undefined}
      data-finished-line-checks
    >
      {runs}
    </FieldMirror>
  )
}
