'use client'

import { Check, Copy, Download, Share } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'

import { ALL_RELEASES_URL } from '../download/releasesUrl'

import { TEXT_LINK_CLASS } from './textLink'

/** The address a phone or a PC hands over to the Mac; short enough to type there. */
const DOWNLOAD_PAGE_ADDRESS = 'corelive.app/download'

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

/** Tells whether the browser can open the share sheet, which reaches a Mac through AirDrop. */
function canShare(): boolean {
  return typeof navigator.share === 'function'
}

/** Hands the address of the download page over to the visitor's Mac. {@link DownloadButton} shows it on every other device. */
function OpenOnYourMac() {
  const isShareable = useSyncExternalStore(
    subscribeToNothing,
    canShare,
    () => false,
  )
  // The buttons need scripts. The address alone is enough without them.
  const isScripted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  )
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
    <>
      <p>CoreLive runs on a Mac. Open this address there:</p>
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
        <div className="flex flex-wrap gap-2">
          {isShareable && (
            <Button size="lg" onClick={shareAddress}>
              <Share />
              Share the link
            </Button>
          )}
          <Button
            size="lg"
            variant={isShareable ? 'outline' : 'default'}
            onClick={copyAddress}
          >
            {copyResult === 'copied' ? <Check /> : <Copy />}
            Copy the link
          </Button>
        </div>
      )}
      <p role="status" className="type-small text-muted-foreground">
        {copyResult === 'copied' && 'Copied. Paste it on your Mac.'}
        {copyResult === 'failed' &&
          'The browser did not allow it. Select the address above and copy it.'}
      </p>
    </>
  )
}

/**
 * Starts the download of the newest CoreLive, and says what comes next where it was pressed.
 *
 * The start page and the download page render it. It is a plain link, so it also works without
 * scripts. A touch screen gets the address for the Mac from the style sheet alone; a PC gets it as
 * soon as the scripts run.
 * @param details - Version, size and requirements, written below the button.
 * @example <DownloadButton details="Needs an M1 chip or later and macOS 13 or later." />
 */
export function DownloadButton({ details }: { details: string }) {
  // Without scripts, and before they run, everyone with a mouse gets the button for a Mac.
  const isOnMac = useSyncExternalStore(subscribeToNothing, isMac, () => true)
  const [isPressed, setIsPressed] = useState(false)

  if (!isOnMac) {
    return (
      <div className="flex flex-col items-start gap-3">
        <OpenOnYourMac />
      </div>
    )
  }

  return (
    <>
      <div className="pointer-coarse:hidden flex flex-col items-start gap-3">
        <Button asChild size="lg">
          {/* A file and not a page, so the browser and not the router opens it. */}
          <a href="/download/mac" onClick={() => setIsPressed(true)}>
            <Download />
            Download for Mac
          </a>
        </Button>
        <p className="type-small max-w-[55ch] text-muted-foreground">
          {details}
        </p>
        <p role="status" className="type-body max-w-[55ch]">
          {isPressed && (
            <>
              When the download is finished, open the file, drag CoreLive to
              Applications, and open it there. Nothing came?{' '}
              <a href={ALL_RELEASES_URL} className={TEXT_LINK_CLASS}>
                Choose the file yourself
              </a>
              , it ends in <span className="whitespace-nowrap">-arm64.dmg</span>
              .
            </>
          )}
        </p>
      </div>
      <div className="pointer-coarse:flex hidden flex-col items-start gap-3">
        <OpenOnYourMac />
      </div>
    </>
  )
}
