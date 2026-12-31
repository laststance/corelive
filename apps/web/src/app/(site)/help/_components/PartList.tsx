'use client'

import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'

import { useShownRows } from './ShownRows'

/** One part of a reference page. */
export interface Part {
  title: string
  /** The address of its heading on the page. */
  id: string
  /** How many rows it has. */
  count: number
}

/** A part is the current one from the moment its heading is this far from the top, below the bars there. */
const READING_LINE_PX = 170

/** The links of {@link PartList} and {@link PartMenu}. */
function PartLinks({
  parts,
  current,
}: {
  parts: readonly Part[]
  current: string | undefined
}) {
  return parts.map(({ id, title, count }) => (
    <li key={id}>
      <a
        href={`#${id}`}
        aria-current={id === current ? 'true' : undefined}
        className="pointer-coarse:min-h-11 flex min-h-8 items-center justify-between gap-3 rounded-md px-3 py-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-foreground"
      >
        {title}
        <span className="type-data text-xs">{count}</span>
      </a>
    </li>
  ))
}

/** The parts that the filter leaves, and the one that a person reads now. */
function useParts(allParts: readonly Part[]) {
  const { counts } = useShownRows()
  const parts = useMemo(
    () =>
      counts === null
        ? allParts
        : allParts
            .map((part) => ({ ...part, count: counts.get(part.id) ?? 0 }))
            .filter(({ count }) => count > 0),
    [allParts, counts],
  )
  const [current, setCurrent] = useState(allParts[0]?.id)

  useCycleEffect(() => {
    let frame = 0
    const update = (): void => {
      const headings = parts
        .map(({ id }) => document.getElementById(id))
        .filter((heading) => heading !== null)
      const passed = headings.filter(
        (heading) => heading.getBoundingClientRect().top < READING_LINE_PX,
      )
      const isAtEnd =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >=
          document.documentElement.scrollHeight - 2
      const heading = isAtEnd ? headings.at(-1) : (passed.at(-1) ?? headings[0])
      if (heading) setCurrent(heading.id)
    }
    const onScroll = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    return (): void => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [parts])

  return { parts, current }
}

/**
 * The parts of a long page beside its rows, with a mark on the one that a person reads now.
 *
 * Reference pages show it on a wide screen; {@link PartMenu} is the same for a narrow one. Without
 * scripts it has no mark.
 * @param parts - The parts in the order of the page.
 * @example <PartList parts={[{ title: 'File', id: 'file', count: 5 }]} />
 */
export function PartList({ parts: allParts }: { parts: readonly Part[] }) {
  const { parts, current } = useParts(allParts)
  return (
    <nav
      aria-label="On this page"
      className="sticky top-12 max-h-[calc(100dvh-6rem)] self-start overflow-y-auto max-xl:hidden xl:col-start-2 xl:row-span-2 xl:row-start-1"
    >
      {/* When no row fits, there is no part to go to. */}
      {parts.length > 0 && (
        <>
          <h2 className="type-small px-3 font-semibold">On this page</h2>
          <ul className="type-small mt-1">
            <PartLinks parts={parts} current={current} />
          </ul>
        </>
      )}
    </nav>
  )
}

/**
 * The parts of a long page behind a button, for a screen without room beside the rows.
 *
 * `RowFilter` shows it next to its field, in the bar that stays at the top.
 * @param parts - The parts in the order of the page.
 * @example <PartMenu parts={[{ title: 'File', id: 'file', count: 5 }]} />
 */
export function PartMenu({ parts: allParts }: { parts: readonly Part[] }) {
  const { parts, current } = useParts(allParts)
  const menu = useRef<HTMLDetailsElement>(null)
  const close = (): void => {
    if (menu.current) menu.current.open = false
  }

  return (
    <details
      ref={menu}
      className="group shrink-0 xl:hidden"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !menu.current?.open) return
        close()
        menu.current.querySelector('summary')?.focus()
      }}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {/* On a long page, the button says where a person is. */}
        <span className="max-w-32 truncate">
          {parts.find(({ id }) => id === current)?.title ?? 'On this page'}
        </span>
        <span className="sr-only">, on this page</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 text-muted-foreground group-open:rotate-180"
        />
      </summary>
      <nav
        aria-label="On this page"
        className="absolute inset-x-0 top-full border-b bg-background"
      >
        <ul
          className="type-small grid max-h-[60dvh] overflow-y-auto overscroll-contain p-1 sm:grid-cols-2"
          // A press on a part goes there, so the list has done its work.
          onClick={close}
        >
          <PartLinks parts={parts} current={current} />
        </ul>
      </nav>
    </details>
  )
}
