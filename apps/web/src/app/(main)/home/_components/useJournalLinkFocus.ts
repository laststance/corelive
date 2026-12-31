import { useRef, type RefObject } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { DayDetailInputSchema } from '@/server/schemas/completed'

/**
 * Takes a person who followed a link to the journal down to it, and keeps it in view while the year loads.
 * {@link CompletedTodos} calls it. A link that also opens a day stays with that day.
 * @param journalRef - The section; it takes the focus.
 * @param hasActivityData - Whether the year above has its height.
 * @param isJournalLink - Whether the address has a search or a filter of the journal.
 * @example useJournalLinkFocus(journalRef, true, search !== '')
 */
export function useJournalLinkFocus(
  journalRef: RefObject<HTMLElement | null>,
  hasActivityData: boolean,
  isJournalLink: boolean,
): void {
  const initialScrollOffset = useRef<number | null>(null)

  // Next can consume the fragment while Dashboard still shows its loading state.
  useInitialEffect(() => {
    const { hash, search } = window.location
    const opensDayDetail = DayDetailInputSchema.safeParse({
      date: new URLSearchParams(search).get('date'),
    }).success
    const isSearchLink = !hash && isJournalLink && !opensDayDetail
    const journal = journalRef.current
    if (journal && (hash === '#journal' || isSearchLink)) {
      journal.scrollIntoView()
      journal.focus({ preventScroll: true })
      if (!hasActivityData) initialScrollOffset.current = window.scrollY
    }
  })

  // Activity cards can push the journal out of view after the first jump.
  useCycleEffect(() => {
    if (!hasActivityData) return

    const scrollOffset = initialScrollOffset.current
    initialScrollOffset.current = null
    const journal = journalRef.current
    if (
      scrollOffset === null ||
      scrollOffset !== window.scrollY ||
      !journal ||
      document.activeElement !== journal
    )
      return

    journal.scrollIntoView()
  }, [hasActivityData, journalRef])
}
