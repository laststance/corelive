import type { RefObject } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { splitSearchWords } from '@/lib/splitSearchWords'

/** Name of the marks; `layout.css` gives them their color with `::highlight()`. */
const HIGHLIGHT_NAME = 'journal-search'

/**
 * Marks the searched words inside the finished lines of the journal.
 *
 * It uses the CSS Custom Highlight API, which paints over the text and changes no element, so copying,
 * reading aloud and selecting stay as they are. A browser without it shows the same rows without marks.
 * {@link CompletedTodos} calls it.
 * @param journalRef - The section with the rows; later rows are marked when they arrive.
 * @param search - The searched text, or an empty one.
 * @example useMarkedSearch(journalRef, 'milk')
 */
export function useMarkedSearch(
  journalRef: RefObject<HTMLElement | null>,
  search: string,
): void {
  useCycleEffect(() => {
    const journal = journalRef.current
    const words = splitSearchWords(search.toLowerCase())
    if (
      !journal ||
      words.length === 0 ||
      typeof CSS === 'undefined' ||
      !CSS.highlights
    )
      return

    const mark = (): void => {
      const ranges: Range[] = []
      for (const line of journal.querySelectorAll('[data-line-text]')) {
        const text = line.firstChild
        if (!(text instanceof Text)) continue
        const letters = text.data.toLowerCase()
        // A letter that changes its length in lower case would move every mark after it.
        if (letters.length !== text.data.length) continue
        for (const word of words) {
          for (
            let start = letters.indexOf(word);
            start !== -1;
            start = letters.indexOf(word, start + word.length)
          ) {
            const range = new Range()
            range.setStart(text, start)
            range.setEnd(text, start + word.length)
            ranges.push(range)
          }
        }
      }
      CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges))
    }

    mark()
    const observer = new MutationObserver(mark)
    observer.observe(journal, { childList: true, subtree: true })
    return (): void => {
      observer.disconnect()
      CSS.highlights.delete(HIGHLIGHT_NAME)
    }
  }, [journalRef, search])
}
