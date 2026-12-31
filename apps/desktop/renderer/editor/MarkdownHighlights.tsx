'use client'

import {
  FieldMirror,
  type FieldTextProps,
} from '@corelive/live-editor/field-mirror'
import {
  markdownRuns,
  type MarkdownKind,
} from '@corelive/live-editor/markdown-runs'
import * as React from 'react'

/** Heavier glyphs of the same width: another font weight would move the text off the field's. */
const HEAVY = '0.03em currentColor'

/**
 * The look of each part, drawn over the field's own text.
 *
 * Nothing here may change the width of a character. The code background lets a selection and the
 * line under composed text show through.
 */
const MARKDOWN_STYLES: Record<MarkdownKind, React.CSSProperties> = {
  heading: { color: 'var(--primary)', WebkitTextStroke: HEAVY },
  bold: { color: 'var(--field-text)', WebkitTextStroke: HEAVY },
  code: {
    // Not the text color from Settings: "Muted" and "Accent" are too faint on this background.
    color: 'var(--foreground)',
    backgroundColor: 'color-mix(in oklab, var(--foreground) 9%, transparent)',
    borderRadius: '3px',
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
  },
  link: {
    textDecorationLine: 'underline',
    textDecorationThickness: '1px',
    textDecorationColor: 'var(--field-text)',
    textUnderlineOffset: '3px',
  },
}

/**
 * Shows the Markdown of a note with style, without touching the field.
 *
 * {@link SharedEditorSurface} renders it as the field's sibling in categories for notes. The
 * field's own text stays visible below, so input methods keep their marks and nothing moves.
 *
 * @param props - The field's value and text metrics, and the text color from Settings.
 * @returns An aria-hidden decoration layer.
 * @example
 * <MarkdownHighlights text="# Plan" color="#111" paddingClassName="p-3" fontClassName="font-sans" fontStyle={style} />
 */
export function MarkdownHighlights({
  color,
  fontStyle,
  ...field
}: FieldTextProps & { color: string }) {
  const style: React.CSSProperties & { '--field-text': string } = {
    ...fontStyle,
    '--field-text': color,
  }
  return (
    <FieldMirror {...field} fontStyle={style} data-markdown-highlights>
      {markdownRuns(field.text).map((run, index) =>
        // Plain runs only hold the styled ones in place.
        run.kind === null ? (
          <React.Fragment key={index}>{run.text}</React.Fragment>
        ) : (
          <span
            key={index}
            data-markdown={run.kind}
            style={MARKDOWN_STYLES[run.kind]}
          >
            {run.text}
          </span>
        ),
      )}
    </FieldMirror>
  )
}
