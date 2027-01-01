'use client'

import { Check, Copy, Download, Share } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useId, useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

import { describeDownload } from '../download/formatRelease'
import type { MacRelease } from '../download/latestMacRelease'
import { ALL_RELEASES_URL } from '../download/releasesUrl'
import { useIsSafari } from '../download/useIsSafari'

import { STANDALONE_LINK_CLASS, TEXT_LINK_CLASS } from './textLink'

/** The address a phone or a PC hands over to the Mac; short enough to type there. */
const DOWNLOAD_PAGE_ADDRESS = 'corelive.app/download'

/**
 * The main action of a public page: larger than every other control, as its title is larger than every
 * other text. On a phone, "Share the link" and "Copy the link" still stand beside each other.
 */
const MAIN_ACTION_CLASS =
  "h-13 text-base has-[>svg]:px-4 sm:text-[17px] sm:has-[>svg]:px-6 [&_svg:not([class*='size-'])]:size-5"

/**
 * The height of the button with its text, in a column and in a row. Every device has the same one: the server sends
 * the button for a Mac, and the page must not move when the scripts put the address for the Mac in its place.
 */
const BLOCK_HEIGHT_CLASS = '@min-[30rem]:min-h-36 @min-[61rem]:min-h-13'

/** The device never changes while a page is open. */
const subscribeToNothing = () => (): void => {}

/**
 * Tells whether the visitor sits at a Mac.
 * @returns
 * - true on a Mac
 * - false on a phone, a tablet or a PC; an iPad calls itself a Macintosh, but has a touch screen
 * @example isMac() // => true
 */
function isMac(): boolean {
  return (
    navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints <= 1
  )
}

/** The part of the User-Agent Client Hints that Chrome and Edge have. TypeScript does not know it. */
interface ChipHints {
  getHighEntropyValues?: (names: string[]) => Promise<{ architecture?: string }>
}

/**
 * Tells whether this Mac has a chip that CoreLive cannot run on.
 * @returns
 * - true when Chrome or Edge reports an Intel chip
 * - false on an Apple chip, and in Safari and Firefox, which do not tell
 * @example await hasIntelChip() // => false
 */
async function hasIntelChip(): Promise<boolean> {
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: ChipHints
  }
  try {
    const hints = await userAgentData?.getHighEntropyValues?.(['architecture'])
    return hints?.architecture === 'x86'
  } catch {
    // A browser may refuse to tell. The text below the button names the chip anyway.
    return false
  }
}

/** Tells whether the browser can open the share sheet, which reaches a Mac through AirDrop. */
function canShare(): boolean {
  return typeof navigator.share === 'function'
}

/** Says which Mac CoreLive needs, below the button and below the address for the Mac. */
function NeededMac() {
  // On its own line the link can be as high as a finger needs, without pulling the text apart.
  const linkClass = cn(
    STANDALONE_LINK_CLASS,
    'pointer-coarse:flex pointer-coarse:w-fit',
  )
  const isOnAnswerPage = usePathname() === '/download'
  return (
    <p>
      Needs Apple silicon (M1 or later) and macOS 13 or later, not an Intel Mac.{' '}
      {isOnAnswerPage ? (
        // Only a plain link marks the question that it leads to.
        <a href="#which-mac" className={linkClass}>
          Which Mac do I need?
        </a>
      ) : (
        // A plain link would load a new page, and the note that a visitor wrote on the start page would be gone.
        <Link href="/download#which-mac" className={linkClass}>
          Which Mac do I need?
        </Link>
      )}
    </p>
  )
}

/** Hands the address of the download page over to the visitor's Mac. {@link DownloadButton} shows it on every other device. */
function OpenOnYourMac() {
  const isShareable = useSyncExternalStore(
    subscribeToNothing,
    canShare,
    () => false,
  )
  // The buttons need scripts. The address alone is enough without them.
  const isScripted = useMounted()
  const [copyResult, setCopyResult] = useState<'copied' | 'failed' | null>(null)
  const addressId = useId()
  const url = `https://${DOWNLOAD_PAGE_ADDRESS}`

  /** Opens the share sheet. Closing it is a choice and needs no message; every other failure does. */
  const shareAddress = async (): Promise<void> => {
    try {
      await navigator.share({ title: 'CoreLive for Mac', url })
    } catch (error) {
      const isClosed =
        error instanceof DOMException && error.name === 'AbortError'
      if (!isClosed) setCopyResult('failed')
    }
  }

  /** Copies the address, or says how to do it by hand when the browser refuses. */
  const copyAddress = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url)
      setCopyResult('copied')
    } catch {
      setCopyResult('failed')
    }
  }

  return (
    <div
      className={cn(
        BLOCK_HEIGHT_CLASS,
        'flex flex-col items-start gap-3 @min-[61rem]:flex-row @min-[61rem]:items-center',
      )}
    >
      <p className="@min-[61rem]:w-48 @min-[61rem]:shrink-0 @min-[61rem]:leading-snug">
        CoreLive runs on a Mac. Open this address there:
      </p>
      {/* The room for the buttons is there before the scripts, so that nothing below them moves. */}
      <div className="flex min-h-27 flex-wrap items-center gap-x-2 gap-y-3 @min-[30rem]:min-h-13 @min-[61rem]:shrink-0">
        <label htmlFor={addressId} className="sr-only">
          Address of the download page
        </label>
        <input
          id={addressId}
          readOnly
          value={DOWNLOAD_PAGE_ADDRESS}
          onFocus={(event) => event.currentTarget.select()}
          className="h-11 w-64 rounded-md border bg-transparent px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {isScripted && (
          <>
            {isShareable && (
              <Button className={MAIN_ACTION_CLASS} onClick={shareAddress}>
                <Share />
                Share the link
              </Button>
            )}
            <Button
              className={MAIN_ACTION_CLASS}
              variant={isShareable ? 'outline' : 'default'}
              onClick={copyAddress}
            >
              {copyResult === 'copied' ? <Check /> : <Copy />}
              Copy the link
            </Button>
          </>
        )}
      </div>
      <div className="max-w-[48ch] min-w-0 space-y-3 type-small text-muted-foreground @min-[30rem]:space-y-0.5 @min-[61rem]:max-w-none @min-[61rem]:leading-4">
        <p role="status" className="min-h-5 @min-[30rem]:min-h-0">
          {copyResult === 'copied' && 'Copied. Paste it on your Mac.'}
          {copyResult === 'failed' &&
            'The browser did not allow it. Select the address above and copy it.'}
        </p>
        <NeededMac />
      </div>
    </div>
  )
}

/**
 * Starts the download of the newest CoreLive, and says what comes next where it was pressed.
 *
 * The start page and the download page render it. It is a plain link, so it also works without
 * scripts. A touch screen gets the address for the Mac from the style sheet alone; a PC gets it as
 * soon as the scripts run.
 * @param release - The newest release, or null when it is unknown.
 * @example <DownloadButton release={release} />
 */
export function DownloadButton({ release }: { release: MacRelease | null }) {
  const isInSafari = useIsSafari()
  // Without scripts the page describes the disk image, so Safari gets that one then.
  const address = isInSafari ? '/download/mac' : '/download/mac?file=dmg'
  const downloadText = describeDownload(release, isInSafari ? 'zip' : 'dmg')
  // Without scripts, and before they run, everyone with a mouse gets the button for a Mac.
  const isOnMac = useSyncExternalStore(subscribeToNothing, isMac, () => true)
  const [isPressed, setIsPressed] = useState(false)
  const [isIntel, setIsIntel] = useState(false)
  useInitialEffect(() => {
    void hasIntelChip().then(setIsIntel)
  })

  if (!isOnMac) {
    return (
      <div className="@container">
        <OpenOnYourMac />
      </div>
    )
  }

  return (
    <div className="@container">
      {/* What the Mac needs stands beside the button where it has room in two lines, and below it elsewhere. */}
      <div
        className={cn(
          BLOCK_HEIGHT_CLASS,
          'flex flex-col items-start gap-x-6 gap-y-3 @min-[61rem]:flex-row pointer-coarse:hidden',
        )}
      >
        {isIntel ? (
          <p className="max-w-[40ch] type-body @min-[61rem]:min-h-13 @min-[61rem]:content-center">
            Your browser reports an Intel chip, and CoreLive does not run on
            one.{' '}
            <a href={address} className={TEXT_LINK_CLASS}>
              Download it for another Mac
            </a>
          </p>
        ) : (
          <>
            {/* The border shows only where the Mac replaces all colors for more contrast. */}
            <Button
              asChild
              className={cn(MAIN_ACTION_CLASS, 'border border-transparent')}
            >
              {/* A file and not a page, so the browser and not the router opens it. */}
              <a href={address} onClick={() => setIsPressed(true)}>
                <Download />
                Download for Mac
              </a>
            </Button>
          </>
        )}
        {/* The next step takes the place of the needs. Its height is reserved, and beside the button the row
            starts at the top, so nothing moves under the pointer. */}
        <div
          role="status"
          className={cn(
            'min-h-[4.25rem] max-w-[48ch] type-small @min-[61rem]:min-h-13 @min-[61rem]:max-w-[80ch] @min-[61rem]:content-center',
            !isPressed && 'text-muted-foreground',
          )}
        >
          {isPressed ? (
            <p>
              {isInSafari
                ? 'Safari asks whether it may download. Press Allow. Then click Downloads in the Dock, and CoreLive in it.'
                : 'The download starts now. Open the file when it is there, and then CoreLive in its window.'}{' '}
              <Link href="/download#steps" className={TEXT_LINK_CLASS}>
                See the three steps
              </Link>
              . Nothing came?{' '}
              {/* It comes from GitHub, so it also works when the browser blocks downloads of this site. It is
                  the same file as before, because the steps beside it describe that one. */}
              <a
                href={
                  (isInSafari ? release?.zip : release?.dmg)?.url ??
                  ALL_RELEASES_URL
                }
                className={TEXT_LINK_CLASS}
              >
                {release ? 'Get the file from GitHub' : 'Look at all versions'}
              </a>
              .
            </p>
          ) : (
            <>
              <NeededMac />
              {downloadText && <p className="mt-1">{downloadText}</p>}
            </>
          )}
        </div>
      </div>
      <div className="hidden pointer-coarse:block">
        <OpenOnYourMac />
      </div>
    </div>
  )
}
