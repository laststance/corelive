'use client'

import { Check, Copy, Download } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { Button } from '@/components/ui/button'

/** The address a phone or a PC hands over to the Mac. */
const DOWNLOAD_PAGE_URL = 'https://www.corelive.app/download'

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

/**
 * Starts the download of the newest CoreLive, and says what comes next where it was pressed.
 *
 * The start page and the download page render it. It is a plain link, so it also works before the
 * scripts are there. On a device that is not a Mac it offers the address for the Mac instead.
 * @param details - Version, size and requirements, written below the button.
 * @example <DownloadButton details="Version 0.33.0, 126 MB. Apple silicon, macOS 13 or later." />
 */
export function DownloadButton({ details }: { details: string }) {
  // Without scripts, and before they run, the visitor gets the button for a Mac.
  const isOnMac = useSyncExternalStore(subscribeToNothing, isMac, () => true)
  const [isStarted, setIsStarted] = useState(false)
  const [isCopied, setIsCopied] = useState(false)

  if (!isOnMac) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p>CoreLive runs on a Mac. Open this page there to download it.</p>
        <Button
          size="lg"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(DOWNLOAD_PAGE_URL)
              setIsCopied(true)
            } catch {
              // No permission to write to the clipboard: the address below can be selected.
              setIsCopied(false)
            }
          }}
        >
          {isCopied ? <Check /> : <Copy />}
          {isCopied ? 'Link copied' : 'Copy the link'}
        </Button>
        <p className="type-small select-all text-muted-foreground">
          {DOWNLOAD_PAGE_URL}
        </p>
        <p className="type-small text-muted-foreground">{details}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <Button asChild size="lg">
        {/* A file and not a page, so the browser and not the router opens it. */}
        <a href="/download/mac" onClick={() => setIsStarted(true)}>
          <Download />
          Download for Mac
        </a>
      </Button>
      <p className="type-small text-muted-foreground" role="status">
        {isStarted
          ? 'The download has started. Open the file, drag CoreLive to Applications, and open it there.'
          : details}
      </p>
    </div>
  )
}
