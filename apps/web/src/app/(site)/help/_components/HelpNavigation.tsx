'use client'

import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { cn } from '@/lib/utils'

/** How far the upper edge of the list fades while something is above it, as its `mask-image` says. */
const FADE_PX = 40

/** The room below the last link, as `pb-12` gives it. */
const LIST_END_PX = 48

/** One list of links with its title. */
interface NavigationGroup {
  title: string
  links: readonly { href: string; label: string }[]
}

function NavigationLinks({
  groups,
  pathname,
}: {
  groups: readonly NavigationGroup[]
  pathname: string
}) {
  return groups.map(({ title, links }) => (
    // Only the topic of the open page shows its pages, so the list is as long as a person needs it.
    <details
      key={title}
      data-topic
      open={links.some(({ href }) => href === pathname)}
      className="group/topic"
    >
      <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 py-1 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <h2 className="text-balance">{title}</h2>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground group-open/topic:rotate-180"
        />
      </summary>
      <ul className="mt-1">
        {links.map(({ href, label }) => {
          const isCurrent = pathname === href
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'flex min-h-8 items-center rounded-md px-3 py-1 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-11',
                  isCurrent && 'bg-muted font-medium text-foreground',
                )}
              >
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </details>
  ))
}

/**
 * The list of all help pages.
 *
 * The frame of the help pages shows it: beside the text on a wide screen, and behind
 * "All pages" on a narrow one. That is a `details` element, so it opens without scripts too.
 * @param groups - Topics with their pages, in the order of the start page.
 * @example <HelpNavigation groups={[{ title: 'Connect', links: [{ href: '/help/chrome', label: 'Chrome extension' }] }]} />
 */
export function HelpNavigation({
  groups,
}: {
  groups: readonly NavigationGroup[]
}) {
  const pathname = usePathname()
  const list = useRef<HTMLElement>(null)

  useCycleEffect(() => {
    const { current: shownList } = list
    const current = shownList?.querySelector('[aria-current]')
    if (!shownList || !current) return
    // Somebody may have closed the topic by hand, and the open page has to stay in sight.
    const topic = current.closest('details')
    if (topic) topic.open = true
    // Room from an earlier page would be counted again.
    shownList.style.paddingBottom = ''
    // Only the list moves: `scrollIntoView` would move the page too.
    const start = shownList.getBoundingClientRect().top - shownList.scrollTop
    const height = Math.min(
      shownList.clientHeight,
      window.innerHeight - shownList.getBoundingClientRect().top,
    )
    const end = current.getBoundingClientRect().bottom - start
    const isShown =
      end <= shownList.scrollTop + height &&
      end - current.clientHeight >= shownList.scrollTop
    if (isShown) return
    const currentTop = end - current.clientHeight
    // A title of a topic comes first, so no line at the top is cut in half. In a low window the
    // topic can be longer than the list, and then the open page counts more.
    const top =
      [...shownList.querySelectorAll('[data-topic]')]
        .map((topic) => topic.getBoundingClientRect().top - start)
        .find((title) => title >= end - height && title <= currentTop) ??
      Math.max(0, end - height)
    // The last topics need some room below them to get that far up.
    const missing =
      top - FADE_PX + shownList.clientHeight - shownList.scrollHeight
    if (missing > 0)
      shownList.style.paddingBottom = `${LIST_END_PX + missing}px`
    // The upper edge fades, and the title has to be below that. The open page counts more, though.
    shownList.scrollTop = Math.max(0, top - FADE_PX, end - height)
  }, [pathname])

  return (
    <>
      <nav
        ref={list}
        aria-label="Help pages"
        // An edge fades when there is more behind it.
        onScroll={({ currentTarget }) =>
          currentTarget.toggleAttribute(
            'data-scrolled',
            currentTarget.scrollTop > 0,
          )
        }
        className="mt-3 min-h-0 space-y-2 overflow-y-auto [mask-image:linear-gradient(to_bottom,black_calc(100%-40px),transparent)] pt-3 pb-12 data-[scrolled]:[mask-image:linear-gradient(to_bottom,transparent,black_40px,black_calc(100%-40px),transparent)] max-lg:hidden"
      >
        <NavigationLinks groups={groups} pathname={pathname} />
      </nav>
      {/* A new page starts with the list closed again. */}
      <details
        key={pathname}
        className="group shrink-0 lg:hidden"
        onToggle={(event) => {
          // React also reports the topics inside, which open and close by themselves.
          if (event.target !== event.currentTarget) return
          // The list can be longer than the screen, so it opens where the person is.
          const pages = event.currentTarget.querySelector('nav')
          const current = pages?.querySelector<HTMLElement>('[aria-current]')
          if (!event.currentTarget.open || !pages || !current) return
          // Only the list moves: `scrollIntoView` can move the page behind it too.
          const { top, height } = current.getBoundingClientRect()
          pages.scrollTop +=
            top -
            pages.getBoundingClientRect().top -
            (pages.clientHeight - height) / 2
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          All pages
          <ChevronDown
            aria-hidden="true"
            className="size-4 text-muted-foreground group-open:rotate-180"
          />
        </summary>
        <nav
          aria-label="Help pages"
          className="absolute inset-x-0 top-full max-h-[70dvh] space-y-1 overflow-y-auto overscroll-contain border-b bg-background px-1 py-2"
        >
          <NavigationLinks groups={groups} pathname={pathname} />
        </nav>
      </details>
    </>
  )
}
