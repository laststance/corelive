import { PenLine } from 'lucide-react'
import { useId, useRef, useState, useSyncExternalStore } from 'react'

import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { isMac } from '@/lib/isMac'

/** Brings LiveEditor to the front with the caret in the note, and starts CoreLive first when it is closed.
 * It writes nothing. The app has it in `DeepLinkManager.handleCreateAction`. */
const OPEN_LIVE_EDITOR_URL = 'corelive://create'

/** The device never changes while the page is open. */
const subscribeToNothing = () => () => undefined

/** Opens LiveEditor through a link that nobody sees. A visible link would also offer to open the address of the app
 * in a new tab, where a PC has no answer to it.
 * @example openLiveEditor()
 */
function openLiveEditor(): void {
  const link = document.createElement('a')
  link.href = OPEN_LIVE_EDITOR_URL
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * The main button of the Dashboard: it opens LiveEditor on this Mac, because lines are written there.
 *
 * A browser never says whether the app has opened. So the press also shows what to do next, and where to get
 * CoreLive when nothing opened. On a phone or a PC it only says that. {@link DashboardContent} puts it at the
 * end of the page header.
 * @example <WriteLineButton />
 */
export function WriteLineButton() {
  const [isOpen, setIsOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const textId = useId()
  const isOnMac = useSyncExternalStore(subscribeToNothing, isMac, () => true)

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          // On a phone only the picture of the button fits beside the title.
          className="max-sm:pointer-coarse:w-11 max-sm:w-9 max-sm:px-0 sm:ml-2"
          onClick={() => {
            if (isMac()) openLiveEditor()
          }}
        >
          <PenLine aria-hidden="true" />
          <span className="max-sm:sr-only">
            Write a line<span className="max-lg:sr-only"> in CoreLive</span>
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="end"
        aria-label="Write a line in CoreLive"
        aria-describedby={textId}
        className="w-80 max-w-[calc(100vw-2rem)] space-y-3 outline-none"
        tabIndex={-1}
        // The link below is the way out and not the next step, so it does not get the focus.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          contentRef.current?.focus()
        }}
      >
        <div id={textId} className="space-y-1">
          <p className="type-body font-medium">
            {isOnMac
              ? 'CoreLive opens on this Mac'
              : 'Lines are written on a Mac'}
          </p>
          <p className="type-small text-pretty text-muted-foreground">
            {isOnMac
              ? 'Write what you did'
              : 'Open CoreLive there, write what you did'}{' '}
            and press{' '}
            <span className="whitespace-nowrap">
              <Kbd>⌘</Kbd> <Kbd>Enter</Kbd>.
            </span>{' '}
            {/* Lines of another Mac say nothing about this one, so everybody hears where to connect. */}
            The line shows up here when {isOnMac ? 'this' : 'that'} Mac is
            connected: Settings ▸ Account in CoreLive.
          </p>
        </div>
        <p className="type-small border-t pt-3 text-muted-foreground">
          {isOnMac ? 'Nothing opened? ' : 'Not on your Mac yet? '}
          <MacDownloadLink className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </p>
      </PopoverContent>
    </Popover>
  )
}
