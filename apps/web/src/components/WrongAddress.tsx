'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { SiteMessage } from '@/app/(site)/_components/SiteMessage'
import { STANDALONE_LINK_CLASS } from '@/app/(site)/_components/textLink'
import { HelpSearch } from '@/app/(site)/help/_components/HelpSearch'
import { findClosest, readWords } from '@/app/(site)/help/_content/findClosest'
import names from '@/app/known-address/names.json'
import { Button } from '@/components/ui/button'
import { useMounted } from '@/hooks/use-mounted'
import { cameFromThisSite } from '@/lib/cameFromThisSite'
import { createReportUrl } from '@/lib/createReportUrl'
import { mayBeSignedIn } from '@/lib/mayBeSignedIn'
import { cn } from '@/lib/utils'

import { LINK_WAIT_ROOM, LinkWait } from './LinkWait'

const LINK_CLASS = `text-foreground ${STANDALONE_LINK_CLASS}`

/** A page of the help, as an address and its question. */
interface HelpPage {
  href: string
  title: string
}

/** What the page says about an address, and where it leads. */
interface Answer {
  text: string
  button?: { href: string; label: string }
}

/** What is true of every wrong address. The server sends it, because only the browser knows the address. */
const GENERAL_ANSWER: Answer = {
  text: 'Check the address for a typing mistake. If a link brought you here, the link may be old.',
}

/**
 * Says that an address has no page, and offers the page that the person most likely meant.
 *
 * It stands in the frame of the website, where the start page, Help and the sign-in always are. One prepared page
 * answers every wrong address, so the server sends what is true of all of them, and it works without scripts. The
 * scripts add the address and a guess in places that are kept free for them: nobody hits a button that has just
 * moved or changed. `not-found.tsx` renders it.
 * @param pages - All pages of the help. Somebody can have left out `/help`, as in `/undo`.
 * @example <WrongAddress pages={pages} />
 */
export function WrongAddress({ pages = [] }: { pages?: readonly HelpPage[] }) {
  // Without a page there is no address either, for example in a test.
  const pathname = usePathname() ?? ''
  const isMounted = useMounted()
  const isSignedIn = isMounted && mayBeSignedIn(document.cookie)
  const page = isMounted ? findMeantPage(pathname) : undefined
  const { text, button } = isMounted
    ? findAnswer(pathname, page, isSignedIn, pages)
    : GENERAL_ANSWER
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
                'Near to': findNearestPage(pathname)?.href,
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
      {/* One line, whatever its length: the browser shows all of it above the page. */}
      <p className="min-h-[1lh] truncate font-mono text-base text-foreground">
        {isMounted ? readAddress(pathname) : null}
      </p>
      {/* As high as the sentence, and as a question with its button, which can need two lines on a phone. */}
      <div aria-live="polite" className="min-h-23 space-y-3 sm:min-h-21">
        <p>{text}</p>
        {button ? (
          <Button
            asChild
            // A question of the help can be longer than a phone is wide.
            className={`${LINK_WAIT_ROOM} h-auto min-h-9 max-w-full shrink py-1.5 text-left wrap-anywhere whitespace-normal`}
          >
            <Link href={button.href}>
              <LinkWait />
              {button.label}
            </Link>
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2 text-foreground">
        <Button
          asChild
          variant={button ? 'outline' : 'default'}
          // An outlined button has a border, and this one keeps its size when it becomes one.
          className={cn(LINK_WAIT_ROOM, !button && 'border border-primary')}
        >
          <Link href="/">
            <LinkWait />
            Start page
          </Link>
        </Button>
        {cameByLink ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => window.history.back()}
          >
            Go back
          </Button>
        ) : null}
      </div>
      <div className="mt-8 flex flex-col gap-2 border-t pt-6 type-body">
        <p>Or look for it in the help:</p>
        {/* A page of its own says more than the mistyped name of it. */}
        <HelpSearch words={isMounted && !page ? readWords(pathname) : []} />
        {isSignedIn ? (
          <p>
            Is it a finished line?{' '}
            <Link href="/home#journal" className={LINK_CLASS}>
              Search your Journal
            </Link>
          </p>
        ) : null}
      </div>
    </SiteMessage>
  )
}

/** Finds what to say about one wrong address, and the best page to offer. {@link WrongAddress} shows it.
 * @param page - What {@link findMeantPage} found.
 * @param isSignedIn - Somebody who is signed in needs neither of the two forms, and a visitor cannot sign out.
 * @example findAnswer('/setings', findMeantPage('/setings'), true, []).button // => { href: '/settings', label: 'Settings' }
 */
function findAnswer(
  pathname: string,
  page: NearPage | undefined,
  isSignedIn: boolean,
  pages: readonly HelpPage[],
): Answer {
  const meant = 'Did you mean this page?'
  if (page?.place === '#account' && !isSignedIn)
    return { text: 'You are signed out in this browser.' }
  const isForm = page?.href === '/login' || page?.href === '/sign-up'
  if (page && !(isForm && isSignedIn))
    return {
      text: meant,
      button: {
        href: `${page.href}${page.place ?? ''}`,
        label:
          page.needsAccount && !isSignedIn
            ? `Sign in to open ${page.label}`
            : page.label,
      },
    }
  const article = page ? undefined : findClosest(readWords(pathname), pages)
  if (article)
    return {
      text: meant,
      button: { href: article.href, label: article.title },
    }
  if (isOfHelp(pathname))
    return {
      text: 'No page of the help has this name.',
      button: { href: '/help', label: 'All questions' },
    }
  return isSignedIn
    ? {
        // One line on every phone, so that the button below it fits into the place.
        text: 'Check it for a typing mistake.',
        button: { href: '/home', label: 'Go to Dashboard' },
      }
    : GENERAL_ANSWER
}

/** Tells whether an address belongs to the help, which knows its own pages best.
 * @example isOfHelp('/help/undo-line') // => true
 */
const isOfHelp = (pathname: string): boolean => /^\/help\//.test(pathname)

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
  {
    href: '/settings',
    place: '#account',
    label: 'Sign out in Settings',
    needsAccount: true,
  },
  { href: '/login', label: 'Sign in', needsAccount: false },
  { href: '/sign-up', label: 'Create account', needsAccount: false },
  { href: '/download', label: 'Download', needsAccount: false },
  { href: '/help', label: 'Help', needsAccount: false },
  { href: '/privacy', label: 'Privacy', needsAccount: false },
]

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
  // A copied address can bring a space along, which the browser writes like this.
  const typed = pathname.toLowerCase().replace(/(?:\/|%20|%c2%a0)+$/, '')
  const near = Object.entries(names)
    .map(([name, page]) => ({
      page,
      mistakes: countMistakes(typed, name),
      allowed: countAllowed(name),
    }))
    .filter(({ mistakes, allowed }) => mistakes <= allowed)
    .sort((left, right) => left.mistakes - right.mistakes)
  const [nearest] = near
  const isTie = near.some(
    ({ page, mistakes }) =>
      mistakes === nearest?.mistakes && page !== nearest.page,
  )
  return isTie
    ? undefined
    : PAGES.find(({ href, place = '' }) => `${href}${place}` === nearest?.page)
}

/** Finds the page of an address, or of the one above it. The help looks among its own pages.
 * @example findMeantPage('/download/windows') // => { href: '/download', label: 'Download', … }
 */
function findMeantPage(pathname: string): NearPage | undefined {
  if (isOfHelp(pathname)) return undefined
  const [, first = '', second = ''] = pathname.toLowerCase().split('/')
  return (
    findNearestPage(pathname) ??
    (second === ''
      ? undefined
      : PAGES.find(({ href, place }) => href === `/${first}` && !place))
  )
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
