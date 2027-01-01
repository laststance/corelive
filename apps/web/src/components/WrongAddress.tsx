'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { SiteMessage } from '@/app/(site)/_components/SiteMessage'
import { STANDALONE_LINK_CLASS } from '@/app/(site)/_components/textLink'
import { HelpSearch } from '@/app/(site)/help/_components/HelpSearch'
import { findClosest, readWords } from '@/app/(site)/help/_content/findClosest'
import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'
import { cameFromThisSite } from '@/lib/cameFromThisSite'
import { createReportUrl } from '@/lib/createReportUrl'
import { mayBeSignedIn } from '@/lib/mayBeSignedIn'
import { cn } from '@/lib/utils'

const LINK_CLASS = `text-foreground ${STANDALONE_LINK_CLASS}`

/**
 * Says that an address has no page, and offers the page that the person most likely meant.
 *
 * It stands in the frame of the website, where the start page, Help and the sign-in always are. Below the
 * message is the search of the help, because it also finds what nobody can guess from an address.
 * `not-found.tsx` renders it.
 * @param help - What an address of the help gets in place of the guess: the nearest article, or a search for its words.
 * @param pages - All pages of the help. Somebody can have left out `/help`, as in `/undo`.
 * @example <WrongAddress help={<WrongHelpAddress pages={pages} />} pages={pages} />
 */
export function WrongAddress({
  help,
  pages = [],
}: {
  help?: ReactNode
  pages?: readonly { href: string; title: string }[]
}) {
  // Without a page there is no address either, for example in a test.
  const pathname = usePathname() ?? ''
  const isMounted = useMounted()
  const isInHelp = isMounted && /^\/help(\/|$)/.test(pathname)
  const isSignedIn = isMounted && mayBeSignedIn(document.cookie)
  const nearest = isMounted && !isInHelp ? findNearestPage(pathname) : undefined
  const guess =
    nearest ?? (isMounted && !isInHelp ? findPageAbove(pathname) : undefined)
  // Somebody who is signed in needs neither of the two forms.
  const page =
    isSignedIn && (guess?.href === '/login' || guess?.href === '/sign-up')
      ? undefined
      : guess
  const article =
    isMounted && !isInHelp && !guess
      ? findClosest(readWords(pathname), pages)
      : undefined
  const meant: NearPage | undefined =
    page ??
    (article && {
      href: article.href,
      label: article.title,
      needsAccount: false,
    })
  const cameByLink = isMounted && cameFromThisSite()

  return (
    <SiteMessage
      title="There is no page at this address"
      isSignedIn={isSignedIn}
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
              className={LINK_CLASS}
            >
              Report it on GitHub
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        ) : undefined
      }
    >
      {/* One prepared page answers every wrong address, and only the browser knows which one it was. Until then
          nothing stands here, so that no press hits a button that is about to change. */}
      <div
        className={cn('noscript:visible space-y-8', !isMounted && 'invisible')}
      >
        <div className="space-y-3">
          <p className="wrap-anywhere font-mono text-base text-foreground">
            {isMounted ? readAddress(pathname) : null}
          </p>
          {isInHelp ? (
            help
          ) : meant ? (
            <div>
              Did you look for this?
              <div className="mt-4 flex flex-wrap gap-2 text-foreground">
                <Button
                  asChild
                  // A question of the help can be longer than a phone is wide.
                  className="h-auto min-h-9 max-w-full shrink whitespace-normal py-1.5 text-left"
                >
                  <Link href={`${meant.href}${meant.place ?? ''}`}>
                    {meant.needsAccount && !isSignedIn
                      ? `Sign in to open ${meant.label}`
                      : meant.label}
                  </Link>
                </Button>
                <WrongAddressExits
                  isFirst={false}
                  hasDashboard={meant.href === '/home'}
                />
              </div>
            </div>
          ) : (
            <div>
              Check it for a typing mistake. If a link brought you here, the
              link may be old.
              <div className="mt-4 flex flex-wrap gap-2 text-foreground">
                <WrongAddressExits isFirst />
              </div>
            </div>
          )}
        </div>
        <div className="type-body space-y-2 border-t pt-6">
          <p className="noscript:hidden">Or look for it in the help:</p>
          <HelpSearch />
          <p className="noscript:block hidden">
            <Link href="/help" className={LINK_CLASS}>
              Look for it in the help
            </Link>
          </p>
          {isSignedIn ? (
            <p>
              Is it a finished line?{' '}
              <Link href="/home#journal" className={LINK_CLASS}>
                Search your Journal
              </Link>
            </p>
          ) : null}
        </div>
      </div>
    </SiteMessage>
  )
}

/**
 * The ways out of a wrong address that always work, beside the page that somebody probably meant.
 *
 * The Dashboard asks for a sign-in first, so a visitor without one gets the start page. {@link WrongAddress}
 * and `WrongHelpAddress` end their row of buttons with it.
 * @param isFirst - Whether nothing better stands before it. Then it is the filled button.
 * @param hasDashboard - The button before it leads to the Dashboard already.
 * @example <WrongAddressExits isFirst />
 */
export function WrongAddressExits({
  isFirst,
  hasDashboard = false,
}: {
  isFirst: boolean
  hasDashboard?: boolean
}) {
  const isMounted = useMounted()
  const isSignedIn = isMounted && mayBeSignedIn(document.cookie)
  return (
    <>
      {isSignedIn && hasDashboard ? null : (
        <Button asChild variant={isFirst ? 'default' : 'outline'}>
          {isSignedIn ? (
            <Link href="/home">Go to Dashboard</Link>
          ) : (
            <Link href="/">Start page</Link>
          )}
        </Button>
      )}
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
  )
}

/** A page that somebody can mean. */
interface NearPage {
  href: string
  /** A part of the page, behind its address. */
  place?: string
  /** The words of its link. */
  label: string
  /** Whether it asks for a sign-in first. */
  needsAccount: boolean
}

/** The pages that somebody can mean. */
const PAGES: readonly NearPage[] = [
  { href: '/home', label: 'Dashboard', needsAccount: true },
  { href: '/home', place: '#journal', label: 'Journal', needsAccount: true },
  { href: '/exp', label: 'EXP+', needsAccount: true },
  { href: '/settings', label: 'Settings', needsAccount: true },
  { href: '/login', label: 'Sign in', needsAccount: false },
  { href: '/sign-up', label: 'Create account', needsAccount: false },
  { href: '/download', label: 'Download', needsAccount: false },
  { href: '/help', label: 'Help', needsAccount: false },
  { href: '/privacy', label: 'Privacy', needsAccount: false },
]

/** Names that people type, each with the page that they mean. */
const NAMES: Readonly<Record<string, string>> = {
  '/home': 'Dashboard',
  '/dashboard': 'Dashboard',
  '/journal': 'Journal',
  '/exp': 'EXP+',
  '/exp+': 'EXP+',
  '/skill-tree': 'EXP+',
  '/skills': 'EXP+',
  '/settings': 'Settings',
  '/account': 'Settings',
  '/login': 'Sign in',
  '/signin': 'Sign in',
  '/sign-in': 'Sign in',
  '/log-in': 'Sign in',
  '/sign-up': 'Create account',
  '/signup': 'Create account',
  '/register': 'Create account',
  '/download': 'Download',
  '/app': 'Download',
  '/mac': 'Download',
  '/releases': 'Download',
  '/changelog': 'Download',
  '/help': 'Help',
  '/contact': 'Help',
  '/docs': 'Help',
  '/faq': 'Help',
  '/guide': 'Help',
  '/support': 'Help',
  '/privacy': 'Privacy',
  '/privacy-policy': 'Privacy',
}

/** How many mistakes a name may have. In a short one, a single letter makes another word. */
function countAllowed(name: string): number {
  if (name.length > 6) return 2
  return name.length > 4 ? 1 : 0
}

/**
 * Finds the page that somebody probably meant.
 *
 * One letter may be wrong, missing or too many, or two may have changed places, and twice that in a long word.
 * More is another word.
 * @param pathname - The address that has no page.
 * @returns The nearest page, or undefined when none is near or two are as near.
 * @example findNearestPage('/setings') // => { href: '/settings', label: 'Settings', … }
 */
export function findNearestPage(pathname: string): NearPage | undefined {
  const typed = pathname.toLowerCase().replace(/\/+$/, '')
  const near = Object.entries(NAMES)
    .map(([name, label]) => ({
      label,
      mistakes: countMistakes(typed, name),
      allowed: countAllowed(name),
    }))
    .filter(({ mistakes, allowed }) => mistakes <= allowed)
    .sort((left, right) => left.mistakes - right.mistakes)
  const [nearest] = near
  const isTie = near.some(
    ({ label, mistakes }) =>
      mistakes === nearest?.mistakes && label !== nearest.label,
  )
  return isTie ? undefined : PAGES.find(({ label }) => label === nearest?.label)
}

/** Finds the page whose address stands at the beginning of a longer one.
 * @example findPageAbove('/download/windows') // => { href: '/download', label: 'Download', … }
 */
function findPageAbove(pathname: string): NearPage | undefined {
  const [, first = '', second = ''] = pathname.toLowerCase().split('/')
  return second === ''
    ? undefined
    : PAGES.find(({ href, place }) => href === `/${first}` && !place)
}

/** Counts how many letters have to be changed, added, left out or exchanged with the next one to get from one word to
 * the other.
 * @example countMistakes('/hoem', '/home') // => 1
 */
function countMistakes(from: string, to: string): number {
  const rows = [Array.from({ length: to.length + 1 }, (_, index) => index)]
  for (let row = 1; row <= from.length; row += 1) {
    const current = [row]
    for (let column = 1; column <= to.length; column += 1) {
      const isSame = from[row - 1] === to[column - 1]
      const isExchanged =
        row > 1 &&
        column > 1 &&
        from[row - 1] === to[column - 2] &&
        from[row - 2] === to[column - 1]
      current.push(
        Math.min(
          rows[row - 1]![column]! + 1,
          current[column - 1]! + 1,
          rows[row - 1]![column - 1]! + (isSame ? 0 : 1),
          isExchanged ? rows[row - 2]![column - 2]! + 1 : Infinity,
        ),
      )
    }
    rows.push(current)
  }
  return rows.at(-1)!.at(-1)!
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
