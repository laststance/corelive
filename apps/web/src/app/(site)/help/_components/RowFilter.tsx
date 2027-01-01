'use client'

import { ListFilter, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'

import { spellingsOf, wordsOf } from '../_content/findHelp'

import { openHelpSearch } from './openHelpSearch'
import { PartMenu, type Part } from './PartList'
import { useShownRows } from './ShownRows'

/** The part of the address that holds the word of the filter. */
const FILTER_PARAMETER = 'filter'

/** The name of the marks in the browser, as the class of the list has it. */
const FOUND_MARK = 'help-found'

/** Tells whether a text has all words of one spelling. */
function fits(text: string, spellings: readonly string[][]): boolean {
  const inText = wordsOf(text)
  return spellings.some((words) =>
    words.every((word) => inText.some((part) => part.includes(word))),
  )
}

/** Marks the typed words in the rows. A browser without this shows the rows without marks. */
function markFound(
  rows: readonly HTMLElement[],
  words: readonly string[],
): void {
  if (!('highlights' in CSS)) return
  const ranges: Range[] = []
  for (const row of rows) {
    const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const text = texts.currentNode.textContent?.toLowerCase() ?? ''
      for (const word of words)
        for (
          let start = text.indexOf(word);
          start !== -1;
          start = text.indexOf(word, start + word.length)
        ) {
          const range = document.createRange()
          range.setStart(texts.currentNode, start)
          range.setEnd(texts.currentNode, start + word.length)
          ranges.push(range)
        }
    }
  }
  CSS.highlights.set(FOUND_MARK, new Highlight(...ranges))
}

/** Finds the row or the part of the list that the address leads to.
 * @returns Nothing for an address without one, and for one that no browser can read, such as `#%`.
 */
function rowInAddress(list: HTMLElement): HTMLElement | null {
  try {
    const target = document.getElementById(
      decodeURIComponent(window.location.hash.slice(1)),
    )
    return list.contains(target) ? target : null
  } catch {
    return null
  }
}

/** Reads the word of the filter from the address. When it would hide the row of the same address, the row counts more.
 * @example wordInAddress(list) // => 'sound', for `?filter=sound`
 */
function wordInAddress(list: HTMLElement): string {
  const word =
    new URLSearchParams(window.location.search).get(FILTER_PARAMETER) ?? ''
  const row = rowInAddress(list)
  const isHidden =
    row?.dataset.row !== undefined &&
    !fits(
      `${row.dataset.row ?? ''} ${row.textContent}`,
      spellingsOf(word).map(wordsOf),
    )
  return isHidden ? '' : word
}

/**
 * A field above the rows of a reference page that hides the ones without the typed words.
 *
 * The rows come from the server and are complete without this. The field only sets `hidden` on
 * them, so that a page with 98 rows does not have to be sent and drawn a second time.
 * @param label - What the field filters, for example `Filter 98 tools`.
 * It stays at the top while a person scrolls, with the list of parts beside it on a narrow screen.
 * The word is in the address too, so a reload or a link shows the same rows.
 * @param suggestions - Words that are worth filtering by, offered as buttons.
 * @param parts - The parts of the page, for the list beside the field.
 * @param picture - Stands above the rows as long as nothing is filtered.
 * @param children - Sections with `ReferenceRow`s.
 * @example <RowFilter label="Filter 37 menu items">{sections}</RowFilter>
 */
export function RowFilter({
  label,
  suggestions = [],
  parts,
  picture,
  children,
}: {
  label: string
  parts: readonly Part[]
  suggestions?: readonly { label: string; word: string }[]
  picture?: ReactNode
  children: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const { setCounts } = useShownRows()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const pictureBox = useRef<HTMLDivElement>(null)
  /** The person changed the word just now. An address with a word may lead to a row further down. */
  const isTyped = useRef(false)
  /** The row that a link leads to while the filter still hides it. */
  const wanted = useRef<HTMLElement | null>(null)

  useCycleEffect(() => {
    const spellings = spellingsOf(query).map(wordsOf)
    const isFiltered = spellings[0]!.length > 0
    const counts = new Map<string, number>()
    let shown = 0
    const found: HTMLElement[] = []
    for (const section of list.current!.querySelectorAll('section')) {
      const rows = [...section.querySelectorAll<HTMLElement>('[data-row]')]
      const heading = section.querySelector('h2')
      const fitting = new Set(
        rows.filter((row) =>
          fits(`${row.dataset.row ?? ''} ${row.textContent}`, spellings),
        ),
      )
      // The title of a part finds all of its rows, but only when none of them has the word itself.
      const isWholePart =
        fitting.size === 0 && fits(heading?.textContent ?? '', spellings)
      let inPart = 0
      for (const row of rows) {
        row.hidden = !isWholePart && !fitting.has(row)
        if (row.hidden) continue
        inPart += 1
        found.push(row)
      }
      section.hidden = rows.length > 0 && inPart === 0
      if (heading) counts.set(heading.id, inPart)
      // A row that fits has to be seen. Without a word, a folded list is closed again.
      const fold = section.querySelector('details')
      if (fold) {
        fold.open = isFiltered || fold.contains(rowInAddress(list.current!))
        // Its button counts all rows of the list, and not the ones that the word leaves.
        fold.querySelector('summary')!.hidden = isFiltered
      }
      shown += inPart
    }
    // The picture has its room back before a row is looked for, or it would push that row down again.
    if (pictureBox.current) pictureBox.current.hidden = isFiltered
    markFound(found, isFiltered ? spellings.flat() : [])
    setCount(isFiltered ? shown : null)
    setCounts(isFiltered ? counts : null)
    wanted.current?.scrollIntoView()
    wanted.current?.focus({ preventScroll: true })
    wanted.current = null
    // The field stays at the top of the window, and the first result can be far above it.
    const { top } = status.current!.getBoundingClientRect()
    if (
      isTyped.current &&
      top < field.current!.getBoundingClientRect().bottom - 1
    )
      status.current!.scrollIntoView({ block: 'start' })
    isTyped.current = false
  }, [query, setCounts])

  // The first draw is the one of the server, which knows no word. After that the address has it.
  useInitialEffect(() => {
    // Words from before the scripts count more than the address, and whoever is in the field keeps the keyboard.
    const { value } = field.current!
    const isInField = document.activeElement === field.current
    const word = value || wordInAddress(list.current!)
    isTyped.current = isInField && value !== ''
    // The browser went to the row before the word hid the ones above it.
    if (word && !isInField) wanted.current = rowInAddress(list.current!)
    setQuery(word)
  })

  useUpdateEffect(() => {
    const address = new URL(window.location.href)
    if (query.trim()) address.searchParams.set(FILTER_PARAMETER, query.trim())
    else address.searchParams.delete(FILTER_PARAMETER)
    window.history.replaceState(null, '', address)
  }, [query])

  useCycleEffect(() => {
    const showRowOfAddress = (): void => {
      const row = rowInAddress(list.current!)
      const fold = row?.closest('details')
      if (fold && !fold.open) {
        fold.open = true
        row!.scrollIntoView()
      }
      // The browser cannot go to a hidden row, so all rows come back first. With a word in the address
      // that finds the row, `followAddress` brings back only those.
      if (!row?.closest('[hidden]') || wordInAddress(list.current!)) return
      wanted.current = row
      setQuery('')
    }
    /** Back can lead to an address with another word, which the field has to show. */
    const followAddress = (): void => {
      const row = rowInAddress(list.current!)
      if (row?.closest('[hidden]')) wanted.current = row
      setQuery(wordInAddress(list.current!))
    }
    window.addEventListener('hashchange', showRowOfAddress)
    window.addEventListener('popstate', followAddress)
    return (): void => {
      window.removeEventListener('hashchange', showRowOfAddress)
      window.removeEventListener('popstate', followAddress)
    }
  }, [])

  /** Puts the word of a button behind what a person typed, in place of the one of another button. */
  const toggleSuggestion = (word: string): void => {
    const last = suggestions.find((each) => query.endsWith(each.word))?.word
    const typed = last ? query.slice(0, -last.length).trim() : query.trim()
    isTyped.current = true
    setQuery(last === word ? typed : `${typed} ${word}`.trim())
  }

  const clear = (): void => {
    setQuery('')
    field.current?.focus()
  }

  return (
    <>
      <div className="sticky top-[var(--bar)] z-10 mt-6 flex items-center gap-2 bg-background py-2 max-xl:-mx-4 max-xl:border-b max-xl:px-4">
        <div className="relative max-w-md min-w-0 flex-1 noscript:hidden">
          <ListFilter
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={field}
            type="search"
            aria-label={label}
            placeholder="Filter"
            value={query}
            onChange={(event) => {
              isTyped.current = true
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              // Escape in an open conversion, for example of Japanese, belongs to the conversion.
              if (event.key === 'Escape' && !event.nativeEvent.isComposing)
                clear()
            }}
            className="h-10 pr-10 pl-9 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Clear the filter"
              onClick={clear}
              className="absolute top-1/2 right-1 size-8 -translate-y-1/2"
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <PartMenu parts={parts} />
      </div>
      {suggestions.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 type-small text-muted-foreground noscript:hidden">
          Show only:
          {suggestions.map(({ label: name, word }) => (
            <Button
              key={word}
              variant="outline"
              size="sm"
              aria-pressed={query.endsWith(word)}
              className="aria-pressed:bg-muted"
              onClick={() => toggleSuggestion(word)}
            >
              {name}
            </Button>
          ))}
        </p>
      )}
      <p
        ref={status}
        role="status"
        className="mt-2 scroll-mt-[calc(var(--bar)+4.5rem)] type-small text-muted-foreground"
      >
        {count !== null && `${count} ${count === 1 ? 'result' : 'results'}`}
      </p>
      {picture && (
        <div ref={pictureBox} className="mt-4">
          {picture}
        </div>
      )}
      <div
        ref={list}
        className="mt-6 space-y-14 [&_::highlight(help-found)]:bg-foreground/15"
      >
        {children}
        {count === 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p>Nothing on this page has “{query.trim()}”.</p>
            <Button variant="outline" onClick={clear}>
              Show all
            </Button>
            <Button
              variant="outline"
              onClick={() => openHelpSearch(query.trim())}
            >
              Search the whole help
            </Button>
          </div>
        )}
      </div>
    </>
  )
}
