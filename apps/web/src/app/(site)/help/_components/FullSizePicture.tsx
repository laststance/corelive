'use client'

import type { StaticImageData } from 'next/image'
import { useRef, useState, type MouseEvent } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import { AppPicture } from '../../_components/AppPicture'
import { TEXT_LINK_CLASS } from '../../_components/textLink'

import { FINGER_ROOM_CLASS } from './fingerRoom'

/**
 * Opens a picture at its own size over the page, so that a person can read the small text in it and
 * is back with Escape.
 *
 * {@link HelpPicture} shows it below each picture that is drawn smaller than it is. Without scripts,
 * and with ⌘, it is a normal link to the file.
 * @param title - What the picture shows, as the line below it says.
 * @example <FullSizePicture light={light} dark={dark} alt="…" title="The menu." width={480} height={380} />
 */
export function FullSizePicture({
  light,
  dark,
  alt,
  title,
  width,
  height,
}: {
  light: StaticImageData
  dark: StaticImageData
  alt: string
  title: string
  width: number
  height: number
}) {
  const [isOpen, setIsOpen] = useState(false)
  /** The pressed link, which gets the focus back. */
  const opener = useRef<HTMLAnchorElement>(null)
  const open = (event: MouseEvent<HTMLAnchorElement>): void => {
    // The browser opens a new tab itself.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    opener.current = event.currentTarget
    setIsOpen(true)
  }
  const linkClass = cn(TEXT_LINK_CLASS, FINGER_ROOM_CLASS)
  return (
    <>
      <a
        href={light.src}
        onClick={open}
        className={cn(linkClass, 'inline-block dark:hidden')}
      >
        Open it in full size
      </a>
      <a
        href={dark.src}
        onClick={open}
        className={cn(linkClass, 'hidden dark:inline-block')}
      >
        Open it in full size
      </a>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            opener.current?.focus()
          }}
          className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] max-sm:grid-rows-[auto_auto_minmax(0,1fr)] sm:w-max sm:max-w-[calc(100%-2rem)] sm:grid-rows-[auto_minmax(0,1fr)]"
        >
          <DialogTitle className="type-body pr-8 font-medium">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">{alt}</DialogDescription>
          <p className="type-small -mt-2 text-muted-foreground sm:hidden">
            Move the picture with a finger to see all of it.
          </p>
          {/* On a phone the picture is wider than the window, and a finger moves it. */}
          <div
            tabIndex={0}
            role="group"
            aria-label="Picture"
            className="overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&_img]:max-w-none"
          >
            <AppPicture
              light={light}
              dark={dark}
              alt={alt}
              isFramed={false}
              width={width}
              height={height}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
