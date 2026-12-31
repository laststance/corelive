'use client'

import { ListFilter } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCycleEffect } from '@/hooks/use-cycle-effect'

import { spellingsOf, wordsOf } from '../_content/findHelp'

import { openHelpSearch } from './openHelpSearch'
import { useShownRows } from './ShownRows'

/**
 * A field above the rows of a reference page that hides the ones without the typed words.
 *
 * The rows come from the server and are complete without this. The field only sets `hidden` on
 * them, so that a page with 102 rows does not have to be sent and drawn a second time.
 * @param label - What the field filters, for example `Filter 102 tools`.
 * @param suggestions - Words that are worth filtering by, offered as buttons.
 * @param children - Sections with `ReferenceRow`s.
 * @example <RowFilter label="Filter 37 menu items">{sections}</RowFilter>
 */
export function RowFilter({
  label,
  suggestions = [],
  children,
}: {
  label: string
  suggestions?: readonly string[]
  children: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const { setCounts } = useShownRows()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  /** The row that a link leads to while the filter still hides it. */
  const wanted = useRef<HTMLElement | null>(null)

  useCycleEffect(() => {
    const spellings = spellingsOf(query).map(wordsOf)
    const isFiltered = spellings[0]!.length > 0
    const counts = new Map<string, number>()
    let shown = 0
    for (const section of list.current!.querySelectorAll('section')) {
      const rows = [...section.querySelectorAll<HTMLElement>('[data-row]')]
      const heading = section.querySelector('h2')
      let inPart = 0
      for (const row of rows) {
        // The title of a part counts for all of its rows.
        const text = wordsOf(
          `${heading?.textContent} ${row.dataset.row} ${row.textContent}`,
        )
        row.hidden = !spellings.some((words) =>
          words.every((word) => text.some((part) => part.includes(word))),
        )
        if (!row.hidden) inPart += 1
      }
      section.hidden = rows.length > 0 && inPart === 0
      if (heading) counts.set(heading.id, inPart)
      shown += inPart
    }
    setCount(isFiltered ? shown : null)
    setCounts(isFiltered ? counts : null)
    wanted.current?.scrollIntoView()
    wanted.current?.focus({ preventScroll: true })
    wanted.current = null
  }, [query, setCounts])

  useCycleEffect(() => {
    const onHashChange = (): void => {
      const id = decodeURIComponent(window.location.hash.slice(1))
      const target = document.getElementById(id)
      // The browser cannot go to a hidden row, so all rows come back first.
      if (!target?.closest('[hidden]') || !list.current?.contains(target))
        return
      wanted.current = target
      setQuery('')
    }
    window.addEventListener('hashchange', onHashChange)
    return (): void => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const clear = (): void => {
    setQuery('')
    field.current?.focus()
  }

  return (
    <>
      <div className="noscript:hidden relative mt-8 max-w-md">
        <ListFilter
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={field}
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Escape in an open conversion, for example of Japanese, belongs to the conversion.
            if (event.key === 'Escape' && !event.nativeEvent.isComposing)
              clear()
          }}
          className="pointer-coarse:h-11 h-10 pl-9"
        />
      </div>
      {suggestions.length > 0 && (
        <p className="noscript:hidden type-small mt-3 flex flex-wrap items-center gap-2 text-muted-foreground">
          Show only:
          {suggestions.map((suggestion) => (
            <Button
              key={suggestion}
              variant="outline"
              size="sm"
              aria-pressed={query === suggestion}
              className="aria-pressed:bg-muted"
              onClick={() => setQuery(query === suggestion ? '' : suggestion)}
            >
              {suggestion}
            </Button>
          ))}
        </p>
      )}
      <p role="status" className="type-small mt-2 text-muted-foreground">
        {count !== null && `${count} ${count === 1 ? 'result' : 'results'}`}
      </p>
      <div ref={list} className="mt-8 space-y-14">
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
