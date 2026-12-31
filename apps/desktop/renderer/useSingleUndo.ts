import { useRef } from 'react'

/** A second press sooner than this belongs to a double click. */
const DOUBLE_CLICK_MS = 500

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
): (line: Line, isPointer: boolean) => void {
  const lastPress = useRef(-Infinity)
  return (line, isPointer): void => {
    const now = performance.now()
    const isSecondClick = isPointer && now - lastPress.current < DOUBLE_CLICK_MS
    if (isPointer) lastPress.current = now
    if (!isSecondClick) void onUndo(line)
  }
}
