'use client'

import { usePathname } from 'next/navigation'
import { useOffline } from 'next/offline'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { match } from 'ts-pattern'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useIsOffline } from '@/hooks/useIsOffline'
import { focusPage } from '@/lib/focusPage'
import {
  giveUpWaitingPress,
  readWaitingPress,
  setWaitingPress,
  subscribeToWaitingPress,
} from '@/lib/waitingPress'

/** Finds the page of this website that a click asks for in this tab.
 * @example findPressedPage(event) // => the link "EXP+", or null for a link to another website
 */
function findPressedPage(event: MouseEvent): HTMLAnchorElement | null {
  const link =
    event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>('a[href]')
      : null
  const isElsewhere =
    link?.origin !== window.location.origin ||
    link.target === '_blank' ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey
  return isElsewhere || link.pathname === window.location.pathname ? null : link
}

/**
 * Says at the lower edge of the window that the connection is gone, and which pressed link waits for it. Cancel gives
 * that link up, because somebody can have begun something else by the time the connection is back.
 *
 * Next.js keeps such a press until the connection is back (`experimental.useOffline`), and nothing on the page
 * would show that. Next.js also notices a network without a way to the website, which the browser calls online. The
 * layouts of the Dashboard, of the public pages and of the two forms render it, and {@link SiteMessage}. A failed
 * page says in its own words that there is no connection, so there only a press is worth the notice. It also steps back
 * while EXP+ has a message with Undo at the same edge, and EXP+ says itself that its numbers are the last ones.
 * @example <OfflineNotice />
 */
export function OfflineNotice() {
  const hasNoNetwork = useIsOffline()
  const isOffline = useOffline() || hasNoNetwork
  const pathname = usePathname()
  const waiting = useSyncExternalStore(
    subscribeToWaitingPress,
    readWaitingPress,
    () => null,
  )
  const [hadNoNetwork, setHadNoNetwork] = useState(hasNoNetwork)
  // Only a network that was gone can be back, so a link that waits remembers it.
  if (hadNoNetwork !== hasNoNetwork && (hasNoNetwork || waiting === null))
    setHadNoNetwork(hasNoNetwork)
  /** The last pressed link. Its own request can be the first one that finds no way. */
  const pressed = useRef<string | null>(null)
  const pressedLink = useRef<HTMLElement | null>(null)
  const notePress = useEffectEvent((event: MouseEvent): void => {
    const link = findPressedPage(event)
    if (!link) return
    pressed.current = `“${link.textContent?.trim()}”`
    pressedLink.current = link
    if (isOffline) setWaitingPress(pressed.current)
  })
  useEffect(() => {
    const listen = (event: MouseEvent): void => {
      notePress(event)
    }
    document.addEventListener('click', listen, true)
    return (): void => document.removeEventListener('click', listen, true)
  }, [])
  useCycleEffect(() => {
    if (isOffline && pressed.current !== null) setWaitingPress(pressed.current)
  }, [isOffline])
  // Nothing waits any more, so the next loss of the connection does not bring the old press back.
  useCycleEffect(() => {
    if (waiting !== null) return
    pressed.current = null
    pressedLink.current = null
  }, [waiting])
  // The page has opened: now, or at once because the browser had it already.
  useCycleEffect(
    () => (): void => {
      pressed.current = null
      setWaitingPress(null)
    },
    [pathname],
  )

  return (
    <div
      // No `status`, because a page can have one of its own.
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4"
    >
      {waiting !== null ? (
        <p
          data-notice
          className="rounded-md border bg-card px-4 py-2 type-small text-card-foreground shadow-md"
        >
          {match({ isOffline, hasNoNetwork, hadNoNetwork })
            .with(
              { hasNoNetwork: true },
              () => `${waiting} opens when the connection is back.`,
            )
            .with(
              { isOffline: true },
              () => `${waiting} opens when this website answers.`,
            )
            .with(
              { hadNoNetwork: true },
              () => `The connection is back. ${waiting} opens now.`,
            )
            .otherwise(() => `${waiting} opens now.`)}{' '}
          {/* Not for a page that is opening already, and not on a failed page: that one waits for its link, and "Try
              again" gives it up there. */}
          {isOffline ? (
            <button
              type="button"
              className="pointer-events-auto rounded-sm underline underline-offset-4 outline-none group-has-data-page-failure/page:hidden focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:min-h-11"
              onClick={() => {
                giveUpWaitingPress()
                // This button goes away with its sentence, and the link can be gone with its dialog or menu.
                pressedLink.current?.focus()
                setTimeout(focusPage)
              }}
            >
              Cancel
            </button>
          ) : null}
        </p>
      ) : isOffline ? (
        <p
          data-notice
          className="rounded-md border bg-card px-4 py-2 type-small text-card-foreground shadow-md group-has-data-page-failure/page:hidden group-has-data-page-news/page:hidden"
        >
          {hasNoNetwork
            ? 'You are offline. Some pages open only when the connection is back.'
            : 'This website does not answer right now. Some pages open only when it does.'}
        </p>
      ) : null}
    </div>
  )
}
