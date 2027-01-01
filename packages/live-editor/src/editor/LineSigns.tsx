'use client'
import type { ReactNode } from 'react'

import { cn } from '../cn'

import { FieldMirror, type FieldTextProps } from './FieldMirror'
import { readLineMark } from './lineMarks'

/**
 * Draws the sign that stands for `- [x] ` or `- [ ] `: a check mark, or an empty box.
 * {@link LineSigns} draws it for each such row of a note.
 * @example <LineSign isFinished className="size-4" />
 */
function LineSign({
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

/** Where a sign stands: in the margin of the note, 24px wide and as high as its row. */
const SIGN_PLACE_CLASS =
  'absolute right-full top-1/2 flex h-[1.5em] w-6 -translate-y-1/2 items-center justify-center text-muted-foreground'
/** As large as the letters, and never wider than the margin. */
const SIGN_SIZE_CLASS = 'size-[1em] max-h-4 max-w-4'

/**
 * Shows a check mark beside each finished line and a box beside each `- [ ] `, so nobody has to know Markdown.
 *
 * The text and the file keep the characters. `line-marks.css` gives them no width, so the words of a line
 * stand at the same place before and after it is finished, and its sign hangs in the margin left of them.
 * The signs are pictures and no controls: the pointer goes through them, to the text below.
 * LiveEditor puts it beside {@link FinishedLineStrikes}. The field needs 24px of space at its left.
 * The website cannot use it: Safari and Firefox do not hide the characters, so its note has
 * {@link FinishedLineChecks}, which covers them.
 * @param props - The field's value and text metrics.
 * @example <LineSigns text="- [x] Ship it" paddingClassName="p-6" fontClassName="line-marks font-sans" fontStyle={style} />
 */
export function LineSigns(props: FieldTextProps) {
  const runs: ReactNode[] = []
  let plainText = ''
  for (const [index, row] of props.text.split('\n').entries()) {
    const mark = readLineMark(row)
    if (!mark) {
      plainText += `${row}\n`
      continue
    }
    const { start, end, isFinished } = mark
    runs.push(
      <span key={`before-${index}`}>{plainText + row.slice(0, start)}</span>,
      <span
        key={index}
        className="relative"
        {...(isFinished ? { 'data-finished-check': true } : {})}
      >
        {row.slice(start, end)}
        <span className={SIGN_PLACE_CLASS}>
          <LineSign isFinished={isFinished} className={SIGN_SIZE_CLASS} />
        </span>
      </span>,
    )
    plainText = `${row.slice(end)}\n`
  }
  return (
    <FieldMirror {...props} data-finished-line-checks>
      {runs}
    </FieldMirror>
  )
}
