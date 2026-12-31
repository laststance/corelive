'use client'
import type * as React from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'

import { cn } from '../cn'

import { MAX_BOX_ROUNDING_ERROR_PX } from './constants'

/** The text metrics a layer shares with the writing field, so both wrap the same way. */
export interface FieldTextProps {
  /** The field's current value; the layer re-renders on every edit. */
  text: string
  /** The field's padding class. */
  paddingClassName: string
  /** The field's font family class. */
  fontClassName: string
  /** The field's font size and line height. */
  fontStyle: React.CSSProperties
}

/** Matches the textarea's own wrapping so every glyph lands on the same line. */
const MIRRORED_TEXT_STYLE: React.CSSProperties = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'break-word',
}

/**
 * Keeps the layer's viewport on the textarea's padding box and the content at its scroll offset.
 * Geometry is read at sub-pixel precision: under Electron page zoom the field lays out at fractional
 * CSS pixels, and a mirror sized to the rounded `clientWidth` would wrap a near-limit line one glyph
 * later than the field, so its marks would leave their text. The border and any classic scrollbar
 * are excluded exactly once.
 * @param textarea - The writing field whose geometry is mirrored; null before it mounts.
 * @param viewport - Clip region covering the field's padding box; null before it mounts.
 * @param content - Padded text layer translated by the field's scroll offset; null before it mounts.
 * @returns Nothing; writes inline geometry on `viewport` and `content` once all three exist.
 * @example syncGeometry(field, viewport, content)
 */
function syncGeometry(
  textarea: HTMLTextAreaElement | null,
  viewport: HTMLDivElement | null,
  content: HTMLDivElement | null,
): void {
  // Any missing node means the layer or its field is not mounted yet; there is nothing to align.
  if (!textarea || !viewport || !content) return
  const fieldBox = textarea.getBoundingClientRect()
  const wrapperBox = viewport.parentElement?.getBoundingClientRect()
  const fieldStyle = getComputedStyle(textarea)
  const borderTop = Number.parseFloat(fieldStyle.borderTopWidth) || 0
  const borderLeft = Number.parseFloat(fieldStyle.borderLeftWidth) || 0
  const borderX =
    borderLeft + (Number.parseFloat(fieldStyle.borderRightWidth) || 0)
  const borderY =
    borderTop + (Number.parseFloat(fieldStyle.borderBottomWidth) || 0)
  // Integer offset/client sizes and a fractional (zoomed) border differ by up to a pixel from rounding
  // alone; only a larger gap is a classic scrollbar. macOS overlay scrollbars take no room at all.
  const hasVerticalScrollbar =
    textarea.offsetWidth - textarea.clientWidth - borderX >
    MAX_BOX_ROUNDING_ERROR_PX
  const hasHorizontalScrollbar =
    textarea.offsetHeight - textarea.clientHeight - borderY >
    MAX_BOX_ROUNDING_ERROR_PX
  viewport.style.top = `${fieldBox.top - (wrapperBox?.top ?? 0) + borderTop}px`
  viewport.style.left = `${fieldBox.left - (wrapperBox?.left ?? 0) + borderLeft}px`
  viewport.style.width = `${fieldBox.width - borderX}px`
  // A classic scrollbar's width is not exposed at sub-pixel precision, so the mirror reserves the same gutter
  // and lets layout subtract it; overlay scrollbars reserve none, so this is a no-op for them.
  viewport.style.setProperty(
    'scrollbar-gutter',
    hasVerticalScrollbar ? 'stable' : 'auto',
  )
  viewport.style.setProperty('scrollbar-width', fieldStyle.scrollbarWidth)
  // Height only clips the mirror and never moves a wrap, so a rare horizontal scrollbar keeps the rounded size.
  viewport.style.height = hasHorizontalScrollbar
    ? `${textarea.clientHeight}px`
    : `${fieldBox.height - borderY}px`
  content.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`
}

/**
 * Finds the writing field that shares the layer's wrapper, the single place both effects read it from.
 * The wrapper in {@link SharedEditorSurface} holds exactly one textarea and its layers.
 * @param viewport - The layer's root element, or null before it mounts.
 * @returns
 * - Mounted layer: the sibling textarea
 * - Unmounted layer or no field: null
 * @example findSiblingField(viewportRef.current) // → the editor surface's <textarea>
 */
function findSiblingField(
  viewport: HTMLDivElement | null,
): HTMLTextAreaElement | null {
  return viewport?.parentElement?.querySelector('textarea') ?? null
}

/**
 * Lays the field's own text over the field, invisible, for children that add marks to it.
 *
 * The text is transparent and the layer ignores the pointer, so typing, input methods, selection
 * and the caret stay the field's own. {@link FinishedLineStrikes} and {@link MarkdownHighlights}
 * render their runs in it, each as a sibling of the field in {@link SharedEditorSurface}.
 *
 * @param children - Runs whose text equals the field's text from its start.
 * @param hasControls - Something in the layer can be pressed, so a screen reader has to find it. Such a layer hides
 *   its repeated text by itself.
 * @returns A layer that follows the field's size and scroll.
 * @example
 * <FieldMirror text={text} paddingClassName="p-3" fontClassName="font-sans" fontStyle={style}>{runs}</FieldMirror>
 */
export function FieldMirror({
  text,
  paddingClassName,
  fontClassName,
  fontStyle,
  children,
  hasControls = false,
  ...layerProps
}: FieldTextProps & {
  children: React.ReactNode
  hasControls?: boolean
  [dataAttribute: `data-${string}`]: boolean
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  // Follow the sibling field's size and scroll for the layer's whole lifetime.
  useEffect(() => {
    const textarea = findSiblingField(viewportRef.current)
    const sync = (): void =>
      syncGeometry(textarea, viewportRef.current, contentRef.current)
    sync()
    if (!textarea) return
    const observer = new ResizeObserver(sync)
    observer.observe(textarea)
    textarea.addEventListener('scroll', sync)
    // The pointer can stand on a control of the layer, and the wheel still means the text below it.
    const viewport = viewportRef.current
    const scrollField = (event: WheelEvent): void =>
      textarea.scrollBy(event.deltaX, event.deltaY)
    viewport?.addEventListener('wheel', scrollField, { passive: true })
    return (): void => {
      observer.disconnect()
      textarea.removeEventListener('scroll', sync)
      viewport?.removeEventListener('wheel', scrollField)
    }
  }, [])

  // An edit or a font/padding change can scroll the field or add a scrollbar before any scroll event fires.
  useLayoutEffect(() => {
    syncGeometry(
      findSiblingField(viewportRef.current),
      viewportRef.current,
      contentRef.current,
    )
  }, [
    text,
    paddingClassName,
    fontClassName,
    fontStyle.fontSize,
    fontStyle.lineHeight,
  ])

  return (
    <div
      ref={viewportRef}
      aria-hidden={!hasControls}
      {...layerProps}
      className="pointer-events-none absolute select-none overflow-hidden"
    >
      <div
        ref={contentRef}
        className={cn('text-transparent', paddingClassName, fontClassName)}
        style={{ ...MIRRORED_TEXT_STYLE, ...fontStyle }}
      >
        {children}
      </div>
    </div>
  )
}
