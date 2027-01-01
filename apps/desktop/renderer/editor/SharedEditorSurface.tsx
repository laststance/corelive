'use client'
import {
  LIVE_EDITOR_FONT_FAMILY_CLASS,
  LIVE_EDITOR_LINE_HEIGHT,
  LIVE_EDITOR_NOTE_LINES_PER_CAP,
} from '@corelive/desktop-contract/live-editor-constants'
import type { UserSettingsState } from '@corelive/desktop-contract/settings'
import { COMPLETED_TITLE_MAX_LENGTH } from '@corelive/live-editor/checkbox-lines'
import { cn } from '@corelive/live-editor/cn'
import { FinishedLineStrikes } from '@corelive/live-editor/finished-line-strikes'
import { canHideLineMarks } from '@corelive/live-editor/line-marks'
import { LINE_MARKS_CLASS } from '@corelive/live-editor/line-marks-font'
import { LineSigns } from '@corelive/live-editor/line-signs'
import { Button } from '@corelive/live-editor/ui/button'
import { X } from 'lucide-react'
import type * as React from 'react'
import { useId } from 'react'

import { useSingleClick } from '../useSingleClick'

import { DRAG_REGION_STYLE, NO_DRAG_REGION_STYLE } from './dragRegion'
import { FieldText } from './FieldText'
import { useCoarsePointer } from './hooks/useCoarsePointer'
import { finishKeys } from './isApplePlatform'
import { MarkdownHighlights } from './MarkdownHighlights'

const NOTE_MAX_LENGTH =
  COMPLETED_TITLE_MAX_LENGTH * LIVE_EDITOR_NOTE_LINES_PER_CAP

/** Accessible name of the note field; the placeholder changes with platform and pointer, this does not. */
const NOTE_FIELD_LABEL = 'Write one thing'

interface SharedEditorSurfaceProps {
  /** The ⋯ button with the settings of this window. */
  windowOptions: React.ReactNode
  textareaProps: Pick<
    React.ComponentProps<'textarea'>,
    | 'ref'
    | 'value'
    | 'onPaste'
    | 'onCut'
    | 'onDrop'
    | 'onBeforeInput'
    | 'onClick'
    | 'onChange'
    | 'onKeyDown'
    | 'onCompositionStart'
    | 'onCompositionEnd'
    | 'onSelect'
  >
  categoryCount: number
  categoryPicker: React.ReactNode
  settings: UserSettingsState
  ember?: React.ReactNode
  nativeHeader?: React.ReactNode
  nativeFooter?: React.ReactNode
  noteMaxLength?: number
  /** A view over the note, such as Details. The note field stays mounted below it. */
  details?: React.ReactNode
  isCategoryListPending: boolean
  isCategoryListError: boolean
  onRetryCategories?: () => void
  isLiveEditorConfigReady: boolean
  activeCategoryId: string | null
  isNoteFieldDisabled: boolean
  /**
   * Draws a hairline strike over every finished (`- [x]`) title. The desktop editor
   * passes keep mode ("Clear finished lines" off); other hosts leave it unset.
   */
  strikeFinishedLines?: boolean
  /** The selected category is for notes: no completion hint and no "Keep line" button. */
  isNotesOnly?: boolean
  /** Nothing was ever finished on this Mac, so the empty note says what belongs there and why. */
  isFirstStart?: boolean
  /** The sign beside a line was pressed: finishes the line of that row, or opens it again. Without it the signs are pictures. */
  onLineSign?: (rowIndex: number) => void
  /** The rows whose check mark can be pressed. */
  finishedRows?: ReadonlySet<number>
  handleKeepLineClick: () => void
  /** The tooltip of the close button, when a key brings the window back. */
  closeHint?: string | undefined
  closeWindow: () => void
}

/** Renders the bundled desktop panel's writing surface; the native adapter supplies persistence controls.
 * The note is the window: one row of controls stands above it and one line of text below it.
 * @param props - Current editor state and the controller's interaction handlers.
 * @returns The native editor header, note field or the view over it, and footer.
 * @example <SharedEditorSurface {...props} />
 */
export function SharedEditorSurface({
  windowOptions,
  textareaProps,
  categoryCount,
  categoryPicker,
  settings,
  ember,
  nativeHeader,
  nativeFooter,
  noteMaxLength = NOTE_MAX_LENGTH,
  details,
  isCategoryListPending,
  isLiveEditorConfigReady,
  activeCategoryId,
  isNoteFieldDisabled,
  strikeFinishedLines = false,
  isNotesOnly = false,
  isFirstStart = false,
  onLineSign,
  finishedRows,
  handleKeepLineClick,
  closeWindow,
  closeHint,
}: SharedEditorSurfaceProps) {
  const isCoarsePointer = useCoarsePointer()
  const noteInputId = useId()

  // Only a loaded config with categories but no active pick can be waiting on a
  // category pick. An empty list is never a prompt: an account with no
  // categories is told so by the picker's own "No categories", and telling
  // someone to pick from a list that has nothing in it is what this must not do.
  const needsCategoryPick =
    isLiveEditorConfigReady && activeCategoryId === null && categoryCount > 0
  // Ordered by honesty about the disabled field: say why it is not ready before
  // inviting anyone to type into it. A network round trip is long enough that
  // "⌘ return finishes it" over a dead textarea reads as a broken editor.
  const placeholder = getNotePlaceholder(
    isCategoryListPending,
    needsCategoryPick,
    isCoarsePointer,
    isNotesOnly,
    isFirstStart,
  )

  return (
    <div
      className="flex h-full min-h-0 w-full flex-col overflow-y-auto"
      data-live-editor-root
    >
      <EditorHeader
        categoryPicker={categoryPicker}
        nativeHeader={nativeHeader}
        windowOptions={windowOptions}
        closeWindow={closeWindow}
        closeHint={closeHint}
      />
      {/* Unmount the count observer when disabled, so Ember makes no background reads. */}
      {ember && <div className="shrink-0 px-6 pt-4">{ember}</div>}
      {details}
      <EditorNoteField
        textareaProps={textareaProps}
        noteId={activeCategoryId}
        isHidden={details !== undefined}
        noteInputId={noteInputId}
        placeholder={placeholder}
        isNoteFieldDisabled={isNoteFieldDisabled}
        noteMaxLength={noteMaxLength}
        settings={settings}
        strikeFinishedLines={strikeFinishedLines}
        highlightMarkdown={isNotesOnly}
        {...(onLineSign ? { onLineSign } : {})}
        {...(finishedRows ? { finishedRows } : {})}
      />

      {/* Touch has no Cmd+Enter (design review DR9): a 44px button under the
          editor keeps the caret line through the same handler. */}
      {isCoarsePointer && !isNotesOnly && details === undefined && (
        <Button
          type="button"
          variant="secondary"
          className="mx-3 mb-2 h-11 shrink-0"
          onClick={handleKeepLineClick}
          disabled={isNoteFieldDisabled}
        >
          Keep line
        </Button>
      )}

      {nativeFooter}
    </div>
  )
}

/** Explains the note field's readiness and input method for {@link SharedEditorSurface}.
 * @param isCategoryListPending - Whether category loading is still in flight.
 * @param needsCategoryPick - Whether a signed-in user must select a category.
 * @param isCoarsePointer - Whether touch is the primary input.
 * @param isNotesOnly - Whether the category is for notes, where nothing is completed.
 * @param isFirstStart - Whether nothing was ever finished on this Mac.
 * @returns Honest loading, selection, or input guidance.
 * @example getNotePlaceholder(false, false, true, false, false)
 */
function getNotePlaceholder(
  isCategoryListPending: boolean,
  needsCategoryPick: boolean,
  isCoarsePointer: boolean,
  isNotesOnly: boolean,
  isFirstStart: boolean,
): string {
  if (isCategoryListPending) return 'Loading your categories…'
  if (needsCategoryPick) return 'Pick a category to start writing'
  if (isNotesOnly)
    return isCoarsePointer
      ? 'Write freely.'
      : `Write freely. ${finishKeys()} starts a new line.`
  if (isCoarsePointer) return "Write one thing. Tap Keep when it's done."
  // Who has never finished a line asks what belongs here, and why.
  return isFirstStart
    ? `Write one thing, such as “Call the dentist”.\nWhen it is done, press ${finishKeys()}. It stays with its day.`
    : `Write one thing. ${finishKeys()} finishes it.`
}

/** The one row of controls: what is open at the left, where to go at the right.
 * Everything between the controls moves the window, so only the controls themselves are excluded.
 * @example <EditorHeader categoryPicker={picker} nativeHeader={actions} windowOptions={options} closeWindow={close} />
 */
function EditorHeader({
  categoryPicker,
  nativeHeader,
  windowOptions,
  closeWindow,
  closeHint = 'Close LiveEditor',
}: Pick<
  SharedEditorSurfaceProps,
  | 'categoryPicker'
  | 'nativeHeader'
  | 'windowOptions'
  | 'closeWindow'
  | 'closeHint'
>) {
  return (
    <header
      className="flex shrink-0 select-none items-center justify-between gap-2 border-b border-border py-1.5 pl-3 pr-2"
      style={DRAG_REGION_STYLE}
    >
      {/* A stretching no-drag wrapper would block window movement through blank space. */}
      <div className="flex min-w-0" style={NO_DRAG_REGION_STYLE}>
        {categoryPicker}
      </div>
      <div
        className="flex shrink-0 items-center gap-0.5"
        style={NO_DRAG_REGION_STYLE}
      >
        {nativeHeader}
        {windowOptions}
        <Button
          variant="ghost"
          size="icon"
          onClick={closeWindow}
          aria-label="Close LiveEditor"
          title={closeHint}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </header>
  )
}

/**
 * The writing field plus its strike and Markdown layers, sharing one set of text metrics.
 * Split from {@link SharedEditorSurface} so the layers can never drift from the field's
 * padding, font and line height. The wrapper hides with Details while the field stays mounted.
 *
 * @param props - The field's controller props, visibility and which layers to show.
 * @returns The positioned field wrapper.
 * @example <EditorNoteField {...fieldProps} strikeFinishedLines />
 */
function EditorNoteField({
  textareaProps,
  noteId,
  isHidden,
  noteInputId,
  placeholder,
  isNoteFieldDisabled,
  noteMaxLength,
  settings,
  strikeFinishedLines,
  highlightMarkdown,
  onLineSign,
  finishedRows,
}: Pick<
  SharedEditorSurfaceProps,
  | 'textareaProps'
  | 'isNoteFieldDisabled'
  | 'settings'
  | 'onLineSign'
  | 'finishedRows'
> & {
  /** The category whose note is open. */
  noteId: string | null
  isHidden: boolean
  noteInputId: string
  placeholder: string
  noteMaxLength: number
  strikeFinishedLines: boolean
  highlightMarkdown: boolean
}) {
  const { liveEditorFontFamily, liveEditorFontSize, liveEditorTextColor } =
    settings
  const { value, ...fieldProps } = textareaProps
  const text = typeof value === 'string' ? value : ''
  // A code block in a category for notes has to show its text as it is.
  const onlyFirstClick = useSingleClick()
  const hasLineSigns = strikeFinishedLines && !highlightMarkdown
  // One source for the field's text metrics: the layers must wrap exactly like the field.
  // The text starts under the name of its category, and the signs of the lines hang in the margin.
  const noteFieldPaddingClass = 'px-6 py-4'
  const noteFieldFontClass = cn(
    LIVE_EDITOR_FONT_FAMILY_CLASS[liveEditorFontFamily],
    hasLineSigns && canHideLineMarks(text) && LINE_MARKS_CLASS,
  )
  const noteFieldFontStyle: React.CSSProperties = {
    fontSize: `${liveEditorFontSize}px`,
    lineHeight: LIVE_EDITOR_LINE_HEIGHT,
  }
  const layerProps = {
    text,
    paddingClassName: noteFieldPaddingClass,
    fontClassName: noteFieldFontClass,
    fontStyle: noteFieldFontStyle,
  }
  // The wrapper positions the layers over the field. It hides with Details
  // while the field stays mounted, so its value, caret and IME state survive.
  return (
    <div
      hidden={isHidden}
      // A finished line gets the opposite button at the same place.
      onClickCapture={onlyFirstClick}
      // Every save to a file locks the field for a moment; only a longer wait may dim it. The layers
      // over the field dim with it, so this stands here and not on the field.
      className="relative flex min-h-16 min-w-0 flex-1 flex-col has-[textarea:disabled]:opacity-50 has-[textarea:disabled]:transition-opacity has-[textarea:disabled]:delay-300"
    >
      <textarea
        {...fieldProps}
        id={noteInputId}
        aria-label={NOTE_FIELD_LABEL}
        placeholder={placeholder}
        disabled={isNoteFieldDisabled}
        maxLength={noteMaxLength}
        // LiveEditor is messy quick-capture — the native red spellcheck underlines
        // make unfinished / mixed-language fragments feel "corrected" and noisy, so
        // we keep the writing surface calm by disabling them. Only the correction
        // overlay is suppressed; typing / IME / save are unaffected (#128).
        spellCheck={false}
        // Token slots only (design review DR8): the panel keeps its translucent look.
        className={cn(
          // No focus line on purpose (Raphtalia, 2026-09-05): the writing surface
          // is the whole panel, so the caret is the focus cue. `outline-none`
          // drops the UA ring; keep it if you re-add a ring so the two never
          // stack. Deliberate WCAG 2.4.7 trade-off for this textarea.
          'min-h-16 min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-muted-foreground',
          noteFieldPaddingClass,
          // The saved face is a stock Tailwind utility (see the class map).
          noteFieldFontClass,
        )}
        // Inline (not a useMemo) — a fresh style object on an intrinsic element is
        // free. Spread NO_DRAG_REGION_STYLE first (load-bearing: keeps the
        // textarea outside the frameless drag region), then layer the saved
        // size and color. lineHeight is unitless so spacing scales with the size.
        style={{
          ...NO_DRAG_REGION_STYLE,
          ...noteFieldFontStyle,
          color: liveEditorTextColor,
        }}
      />
      <FieldText fieldId={noteInputId} noteId={noteId} text={text} />
      {highlightMarkdown && (
        <MarkdownHighlights {...layerProps} color={liveEditorTextColor} />
      )}
      {strikeFinishedLines && (
        <FinishedLineStrikes {...layerProps} isMarkdown={highlightMarkdown} />
      )}
      {hasLineSigns && (
        <LineSigns
          {...layerProps}
          {...(onLineSign ? { onPress: onLineSign } : {})}
          {...(finishedRows ? { finishedRows } : {})}
        />
      )}
    </div>
  )
}
