'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { match } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { createReportUrl } from '@/lib/createReportUrl'
import { log } from '@/lib/logger'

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
let lastTry: { message: string; at: number } | null = null

/**
 * Logs a failed page and tells what its error page has to say.
 * The error page beside the sidebar and the one for all other pages call it.
 * @returns A ref for the element around the title, what is known about the cause, and the state of "Try again".
 * @example const { titleRef, hasFailedAgain, isTrying, tryAgain } = usePageFailure({ error, retry })
 */
export function usePageFailure(
  { error, retry }: PageFailureProps,
  product: 'CoreLive' | 'CoreLive Dashboard' = 'CoreLive Dashboard',
) {
  const titleRef = useRef<HTMLDivElement>(null)
  const [isTrying, startTrying] = useTransition()
  const [hasFailedAgain] = useState(
    () =>
      lastTry?.message === error.message &&
      Date.now() - lastTry.at < SAME_FAILURE_MS,
  )

  useCycleEffect(() => {
    log.error('Page boundary caught a client error:', error)
  }, [error])
  // The page that had the focus is gone. Its successor starts at the title, and the text below announces itself.
  useInitialEffect(() => {
    document.title = `This page could not open | ${product}`
    titleRef.current
      ?.querySelector<HTMLElement>('[data-message-title]')
      ?.focus()
  })

  const isConnectionLost = isConnectionError(error)
  useCycleEffect(() => {
    if (!isConnectionLost) return
    const reload = (): void => window.location.reload()
    window.addEventListener('online', reload)
    return (): void => window.removeEventListener('online', reload)
  }, [isConnectionLost])

  return {
    titleRef,
    isConnectionLost,
    // Only the server gives an error its code.
    isServerError: error.digest !== undefined,
    isTrying,
    hasFailedAgain,
    tryAgain: (): void => {
      if (isTrying) return
      // The browser remembers a script that did not arrive as failed. Only a new document asks again.
      // Without a connection it would get the error page of the browser, so that waits for `online`.
      if (isConnectionLost && navigator.onLine) {
        window.location.reload()
        return
      }
      lastTry = { message: error.message, at: Date.now() }
      startTrying(() => retry())
    },
  }
}

/** Recognizes a page or a part of it that never arrived, as far as the browser tells.
 * @example isConnectionError(new TypeError('Failed to fetch')) // => true
 */
function isConnectionError(error: Error): boolean {
  return (
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    error.name === 'ChunkLoadError' ||
    /failed to fetch|load failed|networkerror|loading chunk|\bload chunk/i.test(
      error.message,
    )
  )
}

/** What a failed page says; it promises nothing about a change that was on its way.
 * @example <PageFailureText hasFailedAgain={false} isConnectionLost={false} isServerError />
 */
export function PageFailureText({
  hasFailedAgain,
  isConnectionLost,
  isServerError = false,
  hasLines = true,
}: {
  hasFailedAgain: boolean
  isConnectionLost: boolean
  /** Whether the server failed; then it is certain that the connection works. */
  isServerError?: boolean
  /** Whether the page can hold changes of finished lines. */
  hasLines?: boolean
}) {
  return (
    <div role="alert" className="space-y-2">
      <p>
        {match({ isConnectionLost, isServerError })
          .with(
            { isConnectionLost: true },
            () =>
              'The connection was lost while it loaded. Check your connection, then try again.',
          )
          .with(
            { isServerError: true },
            () => 'CoreLive had a problem. It is not your connection.',
          )
          .otherwise(() => 'Something went wrong while it loaded.')}
        {hasFailedAgain ? ' It failed again.' : null}
        {hasFailedAgain && !isConnectionLost
          ? ' The other pages may still work.'
          : null}
      </p>
      {hasLines ? (
        <p>
          A failed page does not delete finished lines. If you just changed
          something, check it when the page is back.
        </p>
      ) : null}
    </div>
  )
}

/** "Try again" and the way to a page that works. After a second failure the way out comes first.
 * @param exits - Pages to go to, the best one first. The first that did not fail is offered.
 * @example <PageFailureActions isTrying={false} hasFailedAgain={false} onTryAgain={tryAgain} exits={[{ href: '/home', label: 'Go to Dashboard' }]} />
 */
export function PageFailureActions({
  isTrying,
  hasFailedAgain,
  onTryAgain,
  exits,
}: {
  isTrying: boolean
  hasFailedAgain: boolean
  onTryAgain: () => void
  exits: readonly { href: string; label: string }[]
}) {
  const pathname = usePathname()
  // The page that failed is no way out.
  const exit = exits.find(({ href }) => href !== pathname) ?? exits[0]
  return (
    <>
      <Button
        type="button"
        variant={hasFailedAgain ? 'outline' : 'default'}
        aria-disabled={isTrying}
        onClick={onTryAgain}
      >
        {isTrying ? 'Trying…' : 'Try again'}
      </Button>
      {exit ? (
        <Button asChild variant={hasFailedAgain ? 'default' : 'outline'}>
          {/* A new document also replaces a broken router and an old bundle. */}
          <a href={exit.href}>{exit.label}</a>
        </Button>
      ) : null}
    </>
  )
}

/** Where to tell somebody, with the code that finds this failure in the log of the server.
 * @example <PageFailureNote digest="1234567" />
 */
export function PageFailureNote({ digest }: { digest?: string }) {
  const pathname = usePathname()
  const [failedAt] = useState(() => new Date().toISOString())

  return (
    <p>
      Does it keep failing?{' '}
      <Link
        href={createReportUrl('A page could not open', {
          Page: pathname,
          Time: failedAt,
          Code: digest,
        })}
        target="_blank"
        rel="noopener noreferrer"
        className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Report it on GitHub
        <span className="sr-only"> (opens in a new tab)</span>
      </Link>
      , where everybody can read it
      {digest ? (
        <>
          . Code: <code className="select-all font-mono">{digest}</code>
        </>
      ) : (
        '.'
      )}
    </p>
  )
}
