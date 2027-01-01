import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import Image from 'next/image'
import Link from 'next/link'

import { cn } from '@/lib/utils'

import appIcon from './app-icon.png'
import { NavLink } from './NavLink'
import { SITE_WIDTH_CLASS } from './siteWidth'

/**
 * On a phone the links stand closer, so that the name keeps its place beside them. Only their colors
 * change slowly: a room that shrinks slowly would push the last link out of a window that gets narrow.
 */
const LINK_CLASS = 'px-1.5 transition-colors min-[24.375rem]:px-2.5 sm:px-4'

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
          'flex h-16 items-center justify-between gap-2',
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
            // The three links need the room on the narrowest phones.
            className="rounded-[6px] ring-1 ring-foreground/10 max-[359px]:hidden"
          />
          <span className="whitespace-nowrap">
            CoreLive <StageLabel />
          </span>
        </Link>
        {/* The text of the last link ends where the content ends. */}
        <nav
          aria-label="Main"
          className="-mr-1.5 flex items-center min-[24.375rem]:-mr-2.5 sm:-mr-4"
        >
          <NavLink
            href="/download"
            // "Dashboard" is longer than "Sign in", and the end of the page has this link too.
            className={cn(LINK_CLASS, isSignedIn && 'max-sm:hidden')}
          >
            Download
          </NavLink>
          <NavLink href="/help" className={LINK_CLASS}>
            Help
          </NavLink>
          <NavLink
            href={isSignedIn ? '/home' : '/login'}
            className={LINK_CLASS}
          >
            {isSignedIn ? 'Dashboard' : 'Sign in'}
          </NavLink>
        </nav>
      </div>
    </header>
  )
}
