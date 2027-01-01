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
 * @param article - The help article that the page is about.
 * @example <AuthFrame><AuthForm flow="sign-in" nextPath="/home" query="" /></AuthFrame>
 */
export function AuthFrame({
  children,
  article = '/help/sign-in',
}: {
  children: ReactNode
  article?: '/help/sign-in' | '/help/account'
}) {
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
              className="rounded-[6px] ring-1 ring-foreground/10"
            />
            <span>
              CoreLive <StageLabel />
            </span>
          </Link>
          <Link
            href={article}
            // The form stays as it is, with what somebody has typed.
            target="_blank"
            className="flex min-h-11 items-center rounded-md px-2 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Help
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
        </header>
        <main
          // The keyboard comes here when the control that had it is gone.
          tabIndex={-1}
          className="mx-auto w-full max-w-[400px] flex-1 pt-[max(1rem,8svh)] pb-10 outline-none max-sm:pt-6"
        >
          {children}
          <noscript>
            <p className="mt-4 type-body">
              This form needs JavaScript. Allow it for this site, then reload
              the page.
            </p>
          </noscript>
        </main>
      </div>
      {/* A drawing beside the form. It stays in place while the form grows, and says nothing new. */}
      <div aria-hidden="true" className="hidden border-l bg-muted/40 lg:block">
        <div className="sticky top-0 flex h-svh items-center justify-center p-10">
          <AuthPreview />
        </div>
      </div>
    </div>
  )
}
