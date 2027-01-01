import { PenLine } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { MacDownloadLink } from '@/components/MacDownloadLink'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useIsMac } from '@/hooks/useIsMac'
import { isMac } from '@/lib/isMac'
import { openLiveEditor } from '@/lib/openLiveEditor'

/**
 * The main button of the Dashboard: it opens LiveEditor on this Mac, because lines are written there.
 *
 * A browser never says whether the app has opened. So the press also shows what to do next, and where to get
 * CoreLive when nothing opened. On a PC it only says that, and a phone does not have it. {@link DashboardContent} puts it at the
 * end of the page header.
 * @param isQuiet - A new account has another button to press first: the one that gets CoreLive.
 * @example <WriteLineButton />
 */
export function WriteLineButton({ isQuiet = false }: { isQuiet?: boolean }) {
  const [isOpen, setIsOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const textId = useId()
  const isOnMac = useIsMac()

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={isQuiet ? 'outline' : 'default'}
          // Nobody can write a line on a phone, and the header of a narrow window has no room for it.
          className="ml-2 max-sm:hidden"
          aria-label="Write a line in CoreLive"
          onClick={() => {
            if (isMac()) openLiveEditor()
          }}
        >
          <PenLine aria-hidden="true" />
          <span>
            Write a line<span className="max-lg:hidden"> in CoreLive</span>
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
