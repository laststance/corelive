'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'
import { cameFromThisSite } from '@/lib/cameFromThisSite'
import { createReportUrl } from '@/lib/createReportUrl'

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
  const guess = isMounted ? findNearestPage(pathname) : undefined
  // Somebody who is signed in needs neither of the two forms. The help has its own guess.
  const nearest =
    isInHelp ||
    (isSignedIn && (guess?.href === '/login' || guess?.href === '/sign-up'))
      ? undefined
      : guess
  const cameByLink = isMounted && cameFromThisSite()
  // One filled button: the page that this person most likely meant.
  const variant = nearest || isInHelp ? 'outline' : 'default'

  return (
    <MessageCard
      title="There is no page at this address"
      product="CoreLive"
      note={
        cameByLink ? (
          <p>
            Did a link on this site bring you here?{' '}
            <a
              href={createReportUrl('A link leads nowhere', {
                Address: pathname,
                // The mistyped address itself can be private, and this says enough to find the link.
                'Near to': nearest?.href,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Report it on GitHub
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            , where everybody can read it.
          </p>
        ) : undefined
      }
      actions={
        <>
          {isInHelp ? (
            <Button asChild>
              <Link href="/help">All questions</Link>
            </Button>
          ) : null}
          {nearest ? (
            <Button asChild>
              <Link href={nearest.href}>Go to {nearest.label}</Link>
            </Button>
          ) : null}
          {isSignedIn ? (
            <>
              {nearest?.href === '/home' ? null : (
                <Button asChild variant={variant}>
                  <Link href="/home">Go to Dashboard</Link>
                </Button>
              )}
              <Button asChild variant="outline">
                <Link href="/home#journal">Search your Journal</Link>
              </Button>
            </>
          ) : (
            <Button asChild variant={variant}>
              <Link href="/">Start page</Link>
            </Button>
          )}
          {/* Somebody who is signed in would see this button for a moment. */}
          {isMounted && !isSignedIn && nearest?.href !== '/login' ? (
            <Button asChild variant="outline">
              <Link href="/login">Sign in</Link>
            </Button>
          ) : null}
          {cameByLink ? (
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
        {isMounted ? readAddress(pathname) : null}
      </p>
      <p>
        Check the address for a typing mistake. If a link brought you here, the
        link may be old.
      </p>
      {isInHelp ? help : null}
    </MessageCard>
  )
}

/** The pages that somebody can mean, with the words of their links. */
const PAGES = [
  { href: '/home', label: 'Dashboard' },
  { href: '/skill-tree', label: 'Skill Tree' },
  { href: '/settings', label: 'Settings' },
  { href: '/login', label: 'Sign in' },
  { href: '/sign-up', label: 'Create account' },
  { href: '/download', label: 'Download' },
  { href: '/help', label: 'Help' },
  { href: '/privacy', label: 'Privacy' },
] as const

/** Other names that people know for these pages. */
const OTHER_NAMES: Readonly<Record<string, (typeof PAGES)[number]['href']>> = {
  '/dashboard': '/home',
  '/journal': '/home',
  '/skills': '/skill-tree',
  '/account': '/settings',
  '/signin': '/login',
  '/sign-in': '/login',
  '/log-in': '/login',
  '/signup': '/sign-up',
  '/register': '/sign-up',
}

/**
 * Finds the page that somebody probably meant.
 *
 * One letter may be wrong, missing or too many, and two in a long word. More is another word.
 * @param pathname - The address that has no page.
 * @returns The nearest page, or undefined when none is near or two are as near.
 * @example findNearestPage('/skil-tree') // => { href: '/skill-tree', label: 'Skill Tree' }
 */
export function findNearestPage(
  pathname: string,
): (typeof PAGES)[number] | undefined {
  const typed = pathname.toLowerCase().replace(/\/+$/, '')
  const names = [
    ...PAGES.map(({ href }) => [href, href] as const),
    ...Object.entries(OTHER_NAMES),
  ]
    .map(([name, href]) => ({
      href,
      mistakes: countMistakes(typed, name),
      mayHave: name.length > 6 ? 2 : 1,
    }))
    .sort((left, right) => left.mistakes - right.mistakes)
  const nearest = names[0]
  if (!nearest || nearest.mistakes > nearest.mayHave) return undefined
  const isTie = names.some(
    ({ href, mistakes }) =>
      mistakes === nearest.mistakes && href !== nearest.href,
  )
  return isTie ? undefined : PAGES.find(({ href }) => href === nearest.href)
}

/** Counts how many letters have to be changed, added or left out to get from one word to the other.
 * @example countMistakes('/hom', '/home') // => 1
 */
function countMistakes(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index)
  for (const [row, letter] of [...from].entries()) {
    const current = [row + 1]
    for (const [column, wanted] of [...to].entries())
      current.push(
        Math.min(
          previous[column + 1]! + 1,
          current[column]! + 1,
          previous[column]! + (letter === wanted ? 0 : 1),
        ),
      )
    previous = current
  }
  return previous.at(-1) ?? 0
}

/** Letters that nobody can see. */
const UNSEEN = /[\s\p{C}\p{Default_Ignorable_Code_Point}]/gu

/** Writes an address the way a person typed it. A broken one stays as it is, and so does what nobody can see: a
 * space at the end can be the very mistake.
 * @example readAddress('/%E3%81%82') // => '/あ'
 */
export function readAddress(pathname: string): string {
  try {
    // A typed "%20" must not look like a space.
    return decodeURI(pathname.replaceAll('%25', '%2525')).replace(
      UNSEEN,
      encodeURIComponent,
    )
  } catch {
    return pathname
  }
}
