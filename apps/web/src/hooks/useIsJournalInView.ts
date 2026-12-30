import { useSyncExternalStore } from 'react'

import { JOURNAL_ELEMENT_ID } from '@/lib/showJournal'

/**
 * Listens for anything that can move the journal: scrolling, resizing and content changes.
 * @param onChange - React's store-change callback.
 * @returns Stops every listener.
 * @example const stop = subscribeToJournalPosition(onChange)
 */
function subscribeToJournalPosition(onChange: () => void): () => void {
  const options = { passive: true } as const
  window.addEventListener('scroll', onChange, options)
  window.addEventListener('resize', onChange, options)
  // Cards above the journal grow when their data arrives, without a scroll event.
  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onChange)
  resizeObserver?.observe(document.body)
  return (): void => {
    window.removeEventListener('scroll', onChange)
    window.removeEventListener('resize', onChange)
    resizeObserver?.disconnect()
  }
}

/** Reads whether the visitor has scrolled the journal's top edge past the middle of the window. */
function getIsJournalInView(): boolean {
  const journal = document.getElementById(JOURNAL_ELEMENT_ID)
  return (
    journal !== null &&
    // A tall window shows the journal without scrolling; the top of Home is still the Dashboard.
    window.scrollY > 0 &&
    journal.getBoundingClientRect().top < window.innerHeight / 2
  )
}

/**
 * Tells the sidebar which part of Home the visitor is reading: the activity cards or the journal.
 * @returns True once the page is scrolled and the journal starts above the middle of the window; false on the server.
 * @example const isJournalInView = useIsJournalInView()
 */
export function useIsJournalInView(): boolean {
  return useSyncExternalStore(
    subscribeToJournalPosition,
    getIsJournalInView,
    () => false,
  )
}
