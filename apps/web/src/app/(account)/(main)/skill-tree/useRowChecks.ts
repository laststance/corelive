import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

import { moveRowFocus } from './lib/moveRowFocus'

/**
 * Lets a list with checkboxes check a whole range with Shift, and lets the arrow keys go through it.
 *
 * {@link UnassignedTasksPanel} and {@link NodePopover} use it for their lines.
 * @param rows - The rows in the order of the page.
 * @param onCheckedChange - Told which rows changed: one, or all from the last press to this one.
 * @returns What the element around the list needs, and what a checkbox calls with the index of its row.
 * @example const { listProps, checkRow } = useRowChecks(rows, onCheckedChange)
 */
export function useRowChecks<Row extends { id: string | number }>(
  rows: readonly Row[],
  onCheckedChange: (rows: Row[], isChecked: boolean) => void,
) {
  const isShiftHeld = useRef(false)
  /** The row of the last press, by its id: a search moves the rows. */
  const lastId = useRef<Row['id'] | null>(null)
  const noteShift = (
    event: PointerEvent<HTMLElement> | KeyboardEvent<HTMLElement>,
  ): void => {
    // A press on the words reaches the checkbox as a click of its own, which has lost the key.
    isShiftHeld.current = event.shiftKey
  }
  return {
    listProps: {
      onPointerDownCapture: noteShift,
      onKeyDownCapture: noteShift,
      onKeyDown: moveRowFocus,
    },
    checkRow: (index: number, isChecked: boolean): void => {
      const lastIndex = rows.findIndex(({ id }) => id === lastId.current)
      const from = isShiftHeld.current && lastIndex !== -1 ? lastIndex : index
      lastId.current = rows[index]?.id ?? null
      onCheckedChange(
        rows.slice(Math.min(from, index), Math.max(from, index) + 1),
        isChecked,
      )
    },
  }
}
