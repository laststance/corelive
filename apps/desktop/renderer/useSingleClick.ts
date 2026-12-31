import { useRef, type MouseEvent } from 'react'

/** A second click sooner than this belongs to a double click. */
const DOUBLE_CLICK_MS = 500
/** A pointer that moved further than this means another button. */
const SAME_PLACE_PX = 8

/**
 * Lets a double click press a button once.
 *
 * After Undo, another button comes under the pointer: "Finish again" below the note, or the Undo of the next line in
 * Details. The second click would press that one, and the browser counts it as a first one.
 * @returns A handler for `onClickCapture` of the part of the window with the buttons.
 * @example <footer onClickCapture={useSingleClick()}>
 */
export function useSingleClick(): (event: MouseEvent) => void {
  const last = useRef({ at: -Infinity, x: 0, y: 0 })
  return (event): void => {
    const { target, detail, clientX: x, clientY: y } = event
    // VoiceOver presses without a place.
    if (x === 0 && y === 0) return
    // A key presses without a click, and the text needs both clicks to select a word.
    if (
      detail === 0 ||
      !(target instanceof Element && target.closest('button'))
    )
      return
    const now = performance.now()
    const isSecond =
      now - last.current.at < DOUBLE_CLICK_MS &&
      Math.hypot(x - last.current.x, y - last.current.y) < SAME_PLACE_PX
    if (isSecond) event.stopPropagation()
    else last.current = { at: now, x, y }
  }
}
