import type { RefObject } from 'react'

import { useInitialEffect } from '@/hooks/use-initial-effect'
import { DayDetailInputSchema } from '@/server/schemas/completed'

/** What a person does when they go on by themselves. */
const OWN_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/**
 * Takes a person who followed a link to the journal down to it, and keeps it at the top of the window while the page
 * around it still loads.
 * {@link CompletedTodos} calls it. A link that also opens a day stays with that day.
 * @param journalRef - The section; it takes the focus.
 * @param isJournalLink - Whether the address has a search or a filter of the journal.
 * @example useJournalLinkFocus(journalRef, search !== '')
 */
export function useJournalLinkFocus(
  journalRef: RefObject<HTMLElement | null>,
  isJournalLink: boolean,
): void {
  // Next can consume the fragment while Dashboard still shows its loading state.
  useInitialEffect(() => {
    const { hash, search } = window.location
    const opensDayDetail = DayDetailInputSchema.safeParse({
      date: new URLSearchParams(search).get('date'),
    }).success
    const isSearchLink = !hash && isJournalLink && !opensDayDetail
    const journal = journalRef.current
    if (!journal || (hash !== '#journal' && !isSearchLink)) return
    journal.scrollIntoView()
    journal.focus({ preventScroll: true })
    return keepAtTop(journal)
  })
}

/**
 * Scrolls to the journal again whenever the page gets another height: the year above it can push it down, and a page
 * that is still short cannot scroll far enough. It ends as soon as the person does something.
 * @returns Ends it.
 * @example const stop = keepAtTop(journal)
 */
function keepAtTop(journal: HTMLElement): () => void {
  const page = new ResizeObserver(() => {
    if (document.activeElement === journal) journal.scrollIntoView()
    else stop()
  })
  const stop = (): void => {
    page.disconnect()
    for (const move of OWN_MOVES) window.removeEventListener(move, stop)
  }
  page.observe(document.body)
  for (const move of OWN_MOVES)
    window.addEventListener(move, stop, { passive: true })
  return stop
}
