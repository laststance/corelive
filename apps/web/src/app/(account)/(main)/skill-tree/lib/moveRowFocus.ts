import type { KeyboardEvent } from 'react'
import { match } from 'ts-pattern'

/**
 * Lets the arrow keys, Home and End go from one checkbox of a list to another.
 *
 * The lines without a skill and the lines of a skill use it, so a long list is not one Tab after another.
 * @param event - A press inside the list; every other key is left alone.
 * @example <div onKeyDown={moveRowFocus}>…</div>
 */
export function moveRowFocus(event: KeyboardEvent<HTMLElement>): void {
  const boxes = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      'li [role="checkbox"]',
    ),
  ]
  const index = boxes.findIndex((box) => box === event.target)
  if (index === -1) return
  const next = match(event.key)
    .with('ArrowDown', () => index + 1)
    .with('ArrowUp', () => index - 1)
    .with('Home', () => 0)
    .with('End', () => boxes.length - 1)
    .otherwise(() => null)
  if (next === null) return
  // The page would scroll too.
  event.preventDefault()
  boxes[next]?.focus()
}
