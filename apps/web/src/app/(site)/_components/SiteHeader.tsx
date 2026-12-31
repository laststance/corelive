import Image from 'next/image'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import appIcon from './app-icon.png'
import { SITE_WIDTH_CLASS } from './siteWidth'

/** Name and main links of the public pages. The site layout renders it above every one of them. */
export function SiteHeader() {
  return (
    <header className="border-b">
      <div
        className={cn(
          SITE_WIDTH_CLASS,
          'flex h-16 items-center justify-between gap-4',
        )}
      >
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2 rounded-md font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* The name next to it says what the picture is. */}
          <Image
            src={appIcon}
            alt=""
            width={28}
            height={28}
            className="ring-foreground/10 rounded-[6px] ring-1"
          />
          CoreLive
        </Link>
        {/* The text of the last link ends where the content ends. */}
        <nav aria-label="Main" className="-mr-4 flex items-center">
          {/* A phone cannot use the file, and its narrow header has no room. */}
          <Button asChild variant="ghost" className="max-sm:hidden">
            <Link href="/download">Download</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/help">Help</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/login">Sign in</Link>
          </Button>
        </nav>
      </div>
    </header>
  )
}
