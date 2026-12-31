'use client'

import { ChevronDown } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { cn } from '@/lib/utils'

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
    <div key={title} className="space-y-1">
      <h2 className="px-3 text-sm font-semibold">{title}</h2>
      <ul>
        {links.map(({ href, label }) => {
          const isCurrent = pathname === href
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn(
                  'pointer-coarse:min-h-11 flex min-h-8 items-center rounded-md px-3 py-1 text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  isCurrent && 'bg-muted font-medium text-foreground',
                )}
              >
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  ))
}

/**
 * The list of all help pages.
 *
 * The frame of the help pages shows it: beside the text on a wide screen, and behind
 * "All help pages" on a narrow one. That is a `details` element, so it opens without scripts too.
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
    const current = list.current?.querySelector('[aria-current]')
    if (!list.current || !current) return
    // Only the list moves: `scrollIntoView` would move the page too.
    const shown = list.current.getBoundingClientRect()
    const { top, bottom } = current.getBoundingClientRect()
    if (top < shown.top || bottom > Math.min(shown.bottom, window.innerHeight))
      list.current.scrollTop += top - shown.top - window.innerHeight / 3
  }, [pathname])

  return (
    <>
      <nav
        ref={list}
        aria-label="Help pages"
        className="mt-6 min-h-0 space-y-6 overflow-y-auto pb-12 max-lg:hidden"
      >
        <NavigationLinks groups={groups} pathname={pathname} />
      </nav>
      {/* A new page starts with the list closed again. */}
      <details key={pathname} className="group mt-3 lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          All help pages
          <ChevronDown
            aria-hidden="true"
            className="size-4 text-muted-foreground group-open:rotate-180"
          />
        </summary>
        <nav aria-label="Help pages" className="grid gap-6 py-4 sm:grid-cols-2">
          <NavigationLinks groups={groups} pathname={pathname} />
        </nav>
      </details>
    </>
  )
}
