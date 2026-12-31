'use client'

import { ChevronDown } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'

import { useShownRows } from './ShownRows'

/** One part of a long page. */
export interface Part {
  title: string
  /** The address of its heading on the page. */
  id: string
  /** How many rows it has, on a page that lists names. */
  count?: number
  /** Stands above the first of the parts that belong together. */
  group?: string
}

/** A part is the current one from the moment its heading is this far from the top, below the bars there. */
const READING_LINE_PX = 170

/** The address of the list in the text of an article, for {@link PartBar}. */
const PART_LIST_ID = 'parts'

/** From this width, which Tailwind calls `xl`, the list stands beside the text. */
const BESIDE_THE_TEXT = '(min-width: 1280px)'

/** The links of {@link PartList} and {@link PartMenu}. */
function PartLinks({
  parts,
  current,
  isInText = false,
}: {
  parts: readonly Part[]
  current: string | undefined
  isInText?: boolean
}) {
  return parts.map(({ id, title, count, group }, index) => (
    <li key={id}>
      {group !== undefined && group !== parts[index - 1]?.group && (
        <p
          className={cn(
            'px-3 pb-0.5 max-xl:text-muted-foreground',
            index === 0 ? 'pt-1' : 'pt-3',
          )}
        >
          {group}
        </p>
      )}
      <a
        href={`#${id}`}
        aria-current={id === current ? 'true' : undefined}
        className={cn(
          'pointer-coarse:min-h-11 flex min-h-8 items-center justify-between gap-3 rounded-md px-3 py-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          isInText
            ? // In the text these are links like all others, and the mark has no use: the list scrolls away.
              'underline decoration-border underline-offset-4 hover:decoration-foreground xl:text-muted-foreground xl:no-underline xl:hover:text-foreground xl:aria-[current]:bg-muted xl:aria-[current]:font-medium xl:aria-[current]:text-foreground'
            : 'text-muted-foreground hover:text-foreground aria-[current]:bg-muted aria-[current]:font-medium aria-[current]:text-foreground',
        )}
      >
        {title}
        {count !== undefined && (
          <span className="type-data text-xs">{count}</span>
        )}
      </a>
    </li>
  ))
}

/**
 * The parts that the filter leaves, and the one that a person reads now.
 * @param isChoice - Before a person has got to one, none is marked: a mark on the first case looks like an answer.
 */
function useParts(allParts: readonly Part[], isChoice = false) {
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
  const [current, setCurrent] = useState(isChoice ? undefined : allParts[0]?.id)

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
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 2
      // At the end of the page, the part that a person pressed cannot get up to the line.
      const pressed = isAtEnd
        ? (headings.find(
            (heading) =>
              heading.matches(':target') &&
              heading.getBoundingClientRect().top >= 0,
          ) ?? (window.scrollY > 0 ? headings.at(-1) : undefined))
        : undefined
      const heading =
        pressed ?? passed.at(-1) ?? (isChoice ? undefined : headings[0])
      setCurrent(heading?.id)
    }
    const onScroll = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    // A press on a part does not scroll a page that ends in the window.
    window.addEventListener('hashchange', onScroll)
    return (): void => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('hashchange', onScroll)
    }
  }, [parts, isChoice])

  return { parts, current }
}

/**
 * The parts of a long page beside its text, with a mark on the one that a person reads now.
 *
 * Reference pages show it on a wide screen; {@link PartMenu} is the same for a narrow one. An article
 * has it on every screen: a narrow one shows it before the parts. Without scripts it has no mark.
 * @param parts - The parts in the order of the page.
 * @param title - What stands above the links.
 * @param label - The name of the list for a screen reader.
 * @param isInText - On a narrow screen, the list stands in the text.
 * @param isChoice - The parts are cases, and a person looks for the one that fits.
 * @example <PartList parts={[{ title: 'File', id: 'file', count: 5 }]} />
 */
export function PartList({
  parts: allParts,
  title = 'On this page',
  label = title,
  isInText = false,
  isChoice = false,
}: {
  parts: readonly Part[]
  title?: string
  label?: string
  isInText?: boolean
  isChoice?: boolean
}) {
  const { parts, current } = useParts(allParts, isChoice)
  const list = useRef<HTMLElement>(null)
  // In the text, the list scrolls away, and a screen reader would say a mark that means nothing.
  const isBeside = useMediaQuery(BESIDE_THE_TEXT) || !isInText

  useCycleEffect(() => {
    // In a low window the list scrolls by itself, and the mark has to stay in it.
    const shown = list.current
    const link = shown?.querySelector('[aria-current]')
    if (!shown || shown.scrollHeight <= shown.clientHeight) return
    // At the top of a list of cases none is marked, and the list begins there too.
    if (!link) {
      shown.scrollTop = 0
      return
    }
    const { top, bottom } = link.getBoundingClientRect()
    const edge = shown.getBoundingClientRect()
    // The title and the first group belong to the first part.
    if (link === shown.querySelector('a')) shown.scrollTop = 0
    else if (top < edge.top) shown.scrollTop += top - edge.top
    else if (bottom > edge.bottom) shown.scrollTop += bottom - edge.bottom
  }, [current, isBeside])

  return (
    <nav
      ref={list}
      id={isInText ? PART_LIST_ID : undefined}
      aria-label={label}
      className={cn(
        'self-start xl:sticky xl:top-12 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto',
        isInText
          ? 'max-xl:-mx-3 max-xl:mt-8 max-xl:max-w-[34rem]'
          : 'max-xl:hidden',
      )}
    >
      {/* When no row fits, there is no part to go to. */}
      {parts.length > 0 && (
        <>
          <h2
            className={cn(
              'type-small px-3 font-semibold',
              isInText && 'max-xl:text-base',
            )}
          >
            {title}
          </h2>
          <ul
            className={cn('type-small mt-1', isInText && 'max-xl:text-[15px]')}
          >
            <PartLinks
              parts={parts}
              current={isBeside ? current : undefined}
              isInText={isInText}
            />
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
 * @param titleClassName - How much room the name of the part has.
 * @example <PartMenu parts={[{ title: 'File', id: 'file', count: 5 }]} />
 */
export function PartMenu({
  parts: allParts,
  titleClassName = 'max-w-32',
}: {
  parts: readonly Part[]
  titleClassName?: string
}) {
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
        <span className={cn('truncate', titleClassName)}>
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

/**
 * Says which part of a long article a person reads, and leads to the others, on a screen where the
 * list of {@link PartList} scrolls away.
 *
 * The article page puts it above the parts. It takes no room, so nothing moves when it comes.
 * @param parts - The parts in the order of the page.
 * @example <PartBar parts={[{ title: 'Steps', id: 'steps' }]} />
 */
export function PartBar({ parts }: { parts: readonly Part[] }) {
  const [isListGone, setIsListGone] = useState(false)
  const bar = useRef<HTMLDivElement>(null)

  useCycleEffect(() => {
    const list = document.getElementById(PART_LIST_ID)
    if (!list) return
    const watch = new IntersectionObserver(([entry]) => {
      const isGone =
        entry !== undefined &&
        !entry.isIntersecting &&
        entry.boundingClientRect.top < 0
      // The bar is about to go away, and the focus with it. The list has the same links.
      if (!isGone && bar.current?.contains(document.activeElement))
        list.querySelector('a')?.focus({ preventScroll: true })
      setIsListGone(isGone)
    })
    watch.observe(list)
    return (): void => watch.disconnect()
  }, [])

  return (
    <div ref={bar} className="top-15 sticky z-10 h-0 lg:top-0 xl:hidden">
      {isListGone && (
        <div className="relative border-b bg-background max-lg:-mx-4 max-lg:px-1">
          <PartMenu parts={parts} titleClassName="max-w-[calc(100vw-5rem)]" />
        </div>
      )}
    </div>
  )
}
