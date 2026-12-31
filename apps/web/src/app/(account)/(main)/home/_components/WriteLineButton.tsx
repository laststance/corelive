import { PenLine } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'

import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useHeatmapData } from '@/hooks/useHeatmapData'
import { isMac } from '@/lib/isMac'

/** Brings LiveEditor to the front with the caret in the note, and starts CoreLive first when it is closed.
 * It writes nothing. The app has it in `DeepLinkManager.handleCreateAction`. */
const OPEN_LIVE_EDITOR_URL = 'corelive://create'

/** The device never changes while the page is open. */
const subscribeToNothing = () => () => undefined

/**
 * The main button of the Dashboard: it opens LiveEditor on this Mac, because lines are written there.
 *
 * A browser never says whether the app has opened. So the press also shows what to do next, and where to get
 * CoreLive when nothing opened. On a phone or a PC it only says that. {@link DashboardContent} puts it at the
 * end of the page header.
 * @example <WriteLineButton />
 */
export function WriteLineButton() {
  const { hasData, lastReceivedAt } = useHeatmapData()
  const hasNoMacYet = hasData && lastReceivedAt === null
  const [isOpen, setIsOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const isOnMac = useSyncExternalStore(subscribeToNothing, isMac, () => true)
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          asChild
          // On a phone only the picture of the button fits beside the title.
          className="max-sm:pointer-coarse:w-11 max-sm:w-9 max-sm:px-0 sm:ml-2"
        >
          {/* The same element on every device, so that the keyboard does not lose it after the first paint. */}
          <a
            href={OPEN_LIVE_EDITOR_URL}
            onClick={(event) => {
              if (isMac()) return
              // Nothing would open here. The popover then has to be told, because it follows real presses only.
              event.preventDefault()
              setIsOpen((wasOpen) => !wasOpen)
            }}
          >
            <PenLine aria-hidden="true" />
            <span className="max-sm:sr-only">
              Write a line<span className="max-lg:sr-only"> in CoreLive</span>
            </span>
          </a>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="end"
        aria-label="Write a line in CoreLive"
        className="w-80 max-w-[calc(100vw-2rem)] space-y-3 outline-none"
        tabIndex={-1}
        // The link below is the way out and not the next step, so it does not get the focus.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          contentRef.current?.focus()
        }}
      >
        <div className="space-y-1">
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
            The line shows up here when your Mac is connected.
            {hasNoMacYet
              ? ' Connect it in CoreLive: Settings ▸ Account.'
              : null}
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
