import { StageLabel } from '@corelive/live-editor/ui/StageLabel'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import appIcon from '@/app/(site)/_components/app-icon.png'

import { AuthPreview } from './AuthPreview'

/**
 * The page around the sign-in and sign-up forms: the way back, Help, and a drawing of what the account shows.
 * {@link AuthPage} renders it in every state, and {@link AuthNotice} on every page of the Mac app's sign-in, so
 * that all of them look like one.
 * @param children - The form, with its own title and its own help.
 * @example <AuthFrame><AuthForm flow="sign-in" nextPath="/home" query="" /></AuthFrame>
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-2">
      <div className="flex min-w-0 flex-col px-4 sm:px-6">
        <header className="flex h-16 items-center justify-between">
          <Link
            href="/"
            className="flex min-h-11 items-center gap-2 rounded-md font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Image
              src={appIcon}
              alt=""
              width={28}
              height={28}
              className="ring-foreground/10 rounded-[6px] ring-1"
            />
            <span>
              CoreLive <StageLabel />
            </span>
          </Link>
          <Link
            href="/help/sign-in"
            // The form stays as it is, with what somebody has typed.
            target="_blank"
            className="flex min-h-11 items-center rounded-md px-2 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Help
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
        </header>
        <main className="mx-auto w-full max-w-[400px] flex-1 pb-10 pt-[max(1rem,8svh)] max-sm:pt-6">
          {children}
          <noscript>
            <p className="type-body mt-4">
              This form needs JavaScript. Allow it for this site, then reload
              the page.
            </p>
          </noscript>
        </main>
      </div>
      {/* A drawing beside the form. It stays in place while the form grows, and says nothing new. */}
      <div aria-hidden="true" className="bg-muted/40 hidden border-l lg:block">
        <div className="sticky top-0 flex h-svh items-center justify-center p-10">
          <AuthPreview />
        </div>
      </div>
    </div>
  )
}
