'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'

import { MessageCard } from './MessageCard'

/**
 * Guesses from the cookies whether somebody is signed in.
 *
 * Clerk leaves the time of the sign-in in `__client_uat` for scripts, and 0 after signing out. This
 * page stands outside the pages with an account, so that a wrong address loads no sign-in service.
 * The guess only chooses two links; the Dashboard itself checks who opens it.
 * @param cookies - `document.cookie`.
 * @returns
 * - true when a sign-in has left its time
 * - false after signing out, and for whoever never signed in
 * @example mayBeSignedIn('__client_uat=1') // => true
 */
function mayBeSignedIn(cookies: string): boolean {
  return /(?:^|; )__client_uat=[1-9]/.test(cookies)
}

/**
 * Says that an address has no page, and offers the pages that this person can open.
 * The Dashboard asks for a sign-in first, so a visitor without one gets the start page.
 * `not-found.tsx` renders it.
 * @param help - What an address of the help gets as well, such as its search.
 * @example <WrongAddress help={<WrongHelpAddress pages={pages} />} />
 */
export function WrongAddress({ help }: { help?: ReactNode }) {
  const pathname = usePathname()
  const isMounted = useMounted()
  const isInHelp = isMounted && /^\/help(\/|$)/.test(pathname)
  const isSignedIn = isMounted && mayBeSignedIn(document.cookie)

  return (
    <MessageCard
      title="There is no page at this address"
      product={isInHelp ? 'CoreLive' : 'CoreLive Dashboard'}
      actions={
        <>
          {isInHelp ? (
            <Button asChild>
              <Link href="/help">All questions</Link>
            </Button>
          ) : null}
          {isSignedIn ? (
            <>
              <Button asChild variant={isInHelp ? 'outline' : 'default'}>
                <Link href="/home">Go to Dashboard</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/home#journal">Search your Journal</Link>
              </Button>
            </>
          ) : (
            <Button asChild variant={isInHelp ? 'outline' : 'default'}>
              <Link href="/">Start page</Link>
            </Button>
          )}
          {/* Somebody who is signed in would see this button for a moment. */}
          {isMounted && !isSignedIn ? (
            <Button asChild variant="outline">
              <Link href="/login">Sign in</Link>
            </Button>
          ) : null}
          {isMounted && cameFromThisSite() ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => window.history.back()}
            >
              Go back
            </Button>
          ) : null}
        </>
      }
    >
      {/* One prepared page answers every wrong address, so only the browser knows which one it was. */}
      <p className="wrap-anywhere min-h-5 font-mono text-sm text-foreground">
        {isMounted ? pathname : null}
      </p>
      <p>
        Check the address for a typing mistake. If a link brought you here, the
        link may be old.
      </p>
      {isInHelp ? help : null}
    </MessageCard>
  )
}

/** Whether a link on this site led here; from anywhere else, "Go back" would leave the site.
 * @example cameFromThisSite() // => false in a new tab
 */
function cameFromThisSite(): boolean {
  return (
    window.history.length > 1 &&
    document.referrer.startsWith(window.location.origin)
  )
}
