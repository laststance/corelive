'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'

/** A link in the header that shows when the visitor is on its page. @example <NavLink href="/download">Download</NavLink> */
export function NavLink({
  href,
  className,
  children,
}: Pick<ComponentProps<typeof Button>, 'className' | 'children'> & {
  href: string
}) {
  const isCurrent = usePathname() === href
  return (
    <Button asChild variant="ghost" className={className}>
      <Link
        href={href}
        aria-current={isCurrent ? 'page' : undefined}
        className="aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8"
      >
        {children}
      </Link>
    </Button>
  )
}
