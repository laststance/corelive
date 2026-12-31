'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * A main link of the public pages. It is marked while a visitor is in the part that it leads to.
 *
 * `SiteHeader` uses it.
 * @param href - The start of the part, for example `/help`.
 * @example <HeaderLink href="/help">Help</HeaderLink>
 */
export function HeaderLink({
  href,
  className,
  children,
}: {
  href: string
  className?: string
  children: ReactNode
}) {
  const pathname = usePathname() ?? ''
  const isHere = pathname === href || pathname.startsWith(`${href}/`)
  return (
    <Button
      asChild
      variant="ghost"
      className={cn(isHere && 'bg-muted', className)}
    >
      <Link
        href={href}
        aria-current={pathname === href ? 'page' : isHere ? 'true' : undefined}
      >
        {children}
      </Link>
    </Button>
  )
}
