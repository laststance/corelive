'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef, useState, useSyncExternalStore } from 'react'
import { match } from 'ts-pattern'

import { STANDALONE_LINK_CLASS } from '@/app/(site)/_components/textLink'
import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import {
  describeFailure,
  describeNext,
  useRecovery,
  type FailureCause,
  type Recovery,
} from '@/hooks/useRecovery'
import { createReportUrl } from '@/lib/createReportUrl'
import { focusPage } from '@/lib/focusPage'
import { isMissingPart } from '@/lib/isMissingPart'
import { keepTitle } from '@/lib/keepTitle'
import { forgetTry, isAfterTry, noteTry } from '@/lib/lastTry'
import { log } from '@/lib/logger'
import {
  giveUpWaitingPress,
  readWaitingPress,
  subscribeToWaitingPress,
} from '@/lib/waitingPress'

import { PAGE_FAILURE_TITLE } from './failureTitles'

/** What an error file of Next.js receives. */
export interface PageFailureProps {
  /** The error that React caught; the server adds a digest that its log has too. */
  error: Error & { digest?: string }
  /** Reads the data of the page again and draws it again. */
  retry: () => void
}

/** A second failure within this time belongs to the last press of "Try again". */
const SAME_FAILURE_MS = 30_000

/** The last press of "Try again". React removes the error page while it tries, so no state of it stays. */
let lastPress: { message: string; pathname: string; at: number } | null = null
/** Looks for the focus after a page came back; a failure that comes back instead stops it. */
let focusTimer: ReturnType<typeof setTimeout> | undefined

/** Everything that the parts of an error page need to know. */
interface PageFailure {
  recovery: Recovery
  /** Whether a pressed link waits for the connection, and opens in place of this page. */
  isLinkWaiting: boolean
  cause: Exclude<FailureCause, 'site'>
}

/**
 * Logs a failed page and follows it until it opens.
 * The error page beside the sidebar and the one for all other pages call it.
 * @returns A ref for the element around the page, and what {@link PageFailureText} and
 * {@link PageFailureActions} need.
 * @example const { pageRef, failure } = usePageFailure({ error, retry })
 */
export function usePageFailure(
  { error, retry }: PageFailureProps,
  product: 'CoreLive' | 'CoreLive Dashboard' = 'CoreLive Dashboard',
) {
  const pageRef = useRef<HTMLDivElement>(null)
  const hasMissingPart = isMissingPart(error)
  const isLinkWaiting = useSyncExternalStore(
    subscribeToWaitingPress,
    () => readWaitingPress() !== null,
    () => false,
  )
  /** "Try again" takes the place of a waiting link, and then the page is being opened already. */
  const isTryInstead = useRef(false)
  const recovery = useRecovery({
    open: () => {
      // The website can answer long after the press, and somebody has chosen another page meanwhile.
      if (readWaitingPress() !== null) return
      // The browser remembers a script that did not arrive as failed, so only a new document asks for it again.
      if (hasMissingPart) {
        noteTry()
        window.location.reload()
        return
      }
      lastPress = {
        message: error.message,
        pathname: window.location.pathname,
        at: Date.now(),
      }
      retry()
    },
    asksFirst: hasMissingPart,
    asksAtOnce: hasMissingPart,
    hasFailedAgain: () =>
      isAfterTry() ||
      (lastPress?.message === error.message &&
        lastPress.pathname === window.location.pathname &&
        Date.now() - lastPress.at < SAME_FAILURE_MS),
    // Nothing of this page can have arrived without a connection, so the whole document is fetched again. A link
    // that somebody pressed meanwhile is the better page to open, and Next.js does that.
    reopen: () => {
      if (readWaitingPress() !== null) return
      noteTry()
      window.location.reload()
    },
  })

  // Somebody has given the link up. While it waited, the page let every answer of the website pass, so it asks anew.
  useUpdateEffect(() => {
    if (!isLinkWaiting && !isTryInstead.current) recovery.openWhenThere()
    isTryInstead.current = false
  }, [isLinkWaiting])
  useCycleEffect(() => {
    log.error('Page boundary caught a client error:', error)
  }, [error])
  // The page that had the focus is gone. Its successor starts at the title, and the text below announces itself.
  // After a try that did not help, the button is where somebody goes on.
  useInitialEffect(() => {
    clearTimeout(focusTimer)
    forgetTry()
    pageRef.current
      ?.querySelector<HTMLElement>(
        recovery.lastTry === null ? '[data-message-title]' : '[data-try-again]',
      )
      ?.focus()
    return (): void => {
      // The page is back, and the button that brought it is gone with the keyboard's place.
      focusTimer = setTimeout(focusPage)
    }
  })
  useInitialEffect(() => keepTitle(`${PAGE_FAILURE_TITLE} | ${product}`))

  const failure: PageFailure = {
    recovery: {
      ...recovery,
      tryAgain: (): void => {
        // A try that is under way would not begin anew, and the link would be lost for nothing.
        if (recovery.isTrying) return
        // The last press counts.
        isTryInstead.current = isLinkWaiting
        giveUpWaitingPress()
        recovery.tryAgain()
      },
    },
    isLinkWaiting,
    cause: hasMissingPart
      ? 'part'
      : // Only the server gives an error its code.
        error.digest !== undefined
        ? 'server'
        : 'unknown',
  }
  return { pageRef, failure }
}

/** The room that the first sentence needs, so that the button stays where it is when a shorter one takes its place. */
const ROOM = {
  part: 'max-sm:min-h-[2lh]',
  server: 'max-sm:min-h-[2lh]',
  unknown: 'max-[359px]:min-h-[2lh]',
} as const

/** What a failed page says; it promises nothing about a change that was on its way.
 * @param hasLines - Whether the page can hold changes of finished lines.
 * @example <PageFailureText failure={failure} />
 */
export function PageFailureText({
  failure: { recovery, cause },
  hasLines = true,
}: {
  failure: PageFailure
  hasLines?: boolean
}) {
  return (
    <div role="alert" data-page-failure className="space-y-2">
      <p className={ROOM[cause]}>{describeFailure(recovery, cause)}</p>
      <p>
        {hasLines
          ? 'A failed page does not delete finished lines. If you just changed something, check it when the page is back.'
          : 'CoreLive for Mac works without this website.'}
      </p>
    </div>
  )
}

/** "Try again" and the way to a page that works, and below them what came of the last try. After a second failure
 * the way out comes first. Without a connection it is not there, because it would lead to the error page of the
 * browser.
 * @param exits - Pages to go to, the best one first. The first that did not fail is offered.
 * @example <PageFailureActions failure={failure} exits={[{ href: '/home', label: 'Go to Dashboard' }]} />
 */
export function PageFailureActions({
  failure: { recovery, isLinkWaiting },
  exits,
}: {
  failure: PageFailure
  exits: readonly { href: string; label: string }[]
}) {
  const pathname = usePathname()
  // The page that failed is no way out.
  const exit = exits.find(({ href }) => href !== pathname) ?? exits[0]
  const { state, isTrying, lastTry, tryAgain } = recovery
  // A website that does not answer has no other page either.
  const hasWayOut = state === 'failed' && lastTry?.result !== 'silent'
  const isExitFirst = hasWayOut && lastTry?.result === 'again'
  const tryRef = useRef<HTMLButtonElement>(null)
  // The way out can go while the keyboard stands on it.
  useUpdateEffect(() => {
    if (!hasWayOut && document.activeElement === document.body)
      tryRef.current?.focus()
  }, [hasWayOut])
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={tryRef}
          type="button"
          data-try-again
          variant={isExitFirst ? 'outline' : 'default'}
          aria-disabled={isTrying}
          onClick={tryAgain}
          // Both words fit, so the button beside it stays where it is.
          className="min-w-24"
        >
          {isTrying ? 'Trying…' : 'Try again'}
        </Button>
        {exit && hasWayOut ? (
          <Button asChild variant={isExitFirst ? 'default' : 'outline'}>
            {/* A new document also replaces a broken router and an old bundle. */}
            <a href={exit.href}>{exit.label}</a>
          </Button>
        ) : null}
      </div>
      <p
        role="status"
        // On a phone, and beside the sidebar of a small window, the sentence needs two lines.
        className="mt-3 min-h-5 type-small text-pretty text-muted-foreground max-lg:min-h-10"
      >
        {describeNext(
          recovery,
          'The other pages may still work.',
          isLinkWaiting,
        )}
      </p>
    </>
  )
}

/** Where help is, and where to tell somebody, with the code that finds this failure in the log of the server.
 * @param failure - What {@link usePageFailure} found. Each kind has its own help, and no connection is nothing to report.
 * @example <PageFailureNote digest="1234567" failure={failure} />
 */
export function PageFailureNote({
  digest,
  failure: { recovery, cause },
}: {
  digest?: string
  failure: PageFailure
}) {
  const isOffline = recovery.state !== 'failed'
  const part = match({ isOffline, result: recovery.lastTry?.result, cause })
    .with({ isOffline: true }, () => 'you-are-offline')
    .with({ result: 'silent' }, () => 'this-website-does-not-answer-right-now')
    .with({ cause: 'part' }, () => 'a-part-of-this-page-did-not-arrive')
    .otherwise(() => 'this-page-could-not-open')
  const pathname = usePathname()
  const [failedAt] = useState(() => new Date().toISOString())

  return (
    <div className="space-y-1">
      {/* Without a connection everybody knows why. A line stands there all the same, so the link below it does not move. */}
      <p>
        {isOffline ? 'Until the connection is back:' : 'Does it keep failing?'}
      </p>
      <p className="flex flex-wrap gap-x-4">
        <Link
          href={`/help/page-does-not-open#${part}`}
          className={`text-foreground ${STANDALONE_LINK_CLASS}`}
        >
          What you can do
        </Link>
        {isOffline ? null : (
          <Link
            href={createReportUrl('A page could not open', {
              Page: pathname,
              Time: failedAt,
              Code: digest,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className={`text-foreground ${STANDALONE_LINK_CLASS}`}
          >
            Report it on GitHub
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
        )}
      </p>
      {isOffline ? null : (
        <p>
          You need an account there, and everybody can read the report.
          {digest ? (
            <>
              {' '}
              It has this code:{' '}
              <code className="font-mono select-all">{digest}</code>
            </>
          ) : null}
        </p>
      )}
    </div>
  )
}
