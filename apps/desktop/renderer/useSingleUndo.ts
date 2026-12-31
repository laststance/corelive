import { useRef } from 'react'

/** A second press sooner than this belongs to a double click. */
const DOUBLE_CLICK_MS = 500
/** A pointer that moved further than this means another button. */
const SAME_PLACE_PX = 8

/** Where a pointer pressed; a key has no place. */
export type PressPlace = { x: number; y: number }

/**
 * Lets a double click on "Undo" open one line.
 *
 * The row goes away with the first press, and the next one comes under the pointer. {@link NativeDetails} and
 * {@link YourYear} give the result to their rows.
 * @param onUndo - Opens the line again.
 * @example const undoOnce = useSingleUndo(onUndo)
 */
export function useSingleUndo<Line>(
  onUndo: (line: Line) => Promise<void>,
): (line: Line, place: PressPlace | null) => void {
  const lastPress = useRef({ at: -Infinity, x: 0, y: 0 })
  return (line, place): void => {
    const now = performance.now()
    const { at, x, y } = lastPress.current
    const isSecondClick =
      place !== null &&
      now - at < DOUBLE_CLICK_MS &&
      Math.hypot(place.x - x, place.y - y) < SAME_PLACE_PX
    if (place && !isSecondClick) lastPress.current = { at: now, ...place }
    if (!isSecondClick) void onUndo(line)
  }
}
