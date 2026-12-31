'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'

/**
 * A link in the header that shows when the visitor is on its page, or on a page below it.
 * @example <NavLink href="/help">Help</NavLink>
 */
export function NavLink({
  href,
  className,
  children,
}: Pick<ComponentProps<typeof Button>, 'className' | 'children'> & {
  href: string
}) {
  // Without a page there is no address either, for example in a test.
  const pathname = usePathname() ?? ''
  const isCurrent = pathname === href
  const isInside = pathname.startsWith(`${href}/`)
  return (
    <Button asChild variant="ghost" className={className}>
      <Link
        href={href}
        aria-current={isCurrent ? 'page' : isInside ? 'true' : undefined}
        className="aria-[current]:underline aria-[current]:decoration-2 aria-[current]:underline-offset-8"
      >
        {children}
      </Link>
    </Button>
  )
}
