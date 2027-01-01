import Image from 'next/image'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import appIcon from './app-icon.png'
import { NavLink } from './NavLink'
import { SITE_WIDTH_CLASS } from './siteWidth'

/**
 * Name and main links of the public pages. The site layout renders it above every one of them, and
 * {@link SiteMessage} above the message of an error page.
 * @param isSignedIn - Whether the last link leads to the Dashboard and not to the sign-in.
 * @example <SiteHeader />
 */
export function SiteHeader({ isSignedIn = false }: { isSignedIn?: boolean }) {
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
          {/* The three links need the room on the narrowest phones. */}
          <span className="max-[359px]:sr-only">CoreLive</span>
        </Link>
        {/* The text of the last link ends where the content ends. */}
        <nav aria-label="Main" className="-mr-2.5 flex items-center sm:-mr-4">
          <NavLink href="/download" className="max-sm:px-2.5">
            Download
          </NavLink>
          <NavLink href="/help" className="max-sm:px-2.5">
            Help
          </NavLink>
          <NavLink
            href={isSignedIn ? '/home' : '/login'}
            className="max-sm:px-2.5"
          >
            {isSignedIn ? 'Dashboard' : 'Sign in'}
          </NavLink>
        </nav>
      </div>
    </header>
  )
}
