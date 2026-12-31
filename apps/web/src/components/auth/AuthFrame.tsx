import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import appIcon from '@/app/(site)/_components/app-icon.png'

import type { AuthFlow } from './authFlow'
import { AuthPreview } from './AuthPreview'
import { SignInHelp } from './SignInHelp'

const LINK_CLASS =
  'pointer-coarse:min-h-11 inline-flex items-center rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'

/**
 * The page around the sign-in and sign-up forms: the way back, what the account shows, and what leaves the Mac.
 * {@link AuthPage} renders it in every state, so the page keeps its shape while the form loads.
 * @param flow - Creating an account needs one more sentence.
 * @param children - The form.
 * @example <AuthFrame flow="sign-in"><SignIn /></AuthFrame>
 */
export function AuthFrame({
  flow,
  children,
}: {
  flow: AuthFlow
  children: ReactNode
}) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col px-4 sm:px-6">
        <header className="flex h-16 items-center">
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
            CoreLive
          </Link>
        </header>
        <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col pb-8 pt-[max(1rem,14svh)]">
          {children}
          <noscript>
            <p className="type-body">
              This form needs JavaScript. Allow it for this site, then reload
              the page.
            </p>
          </noscript>
          <div className="type-small mt-6 space-y-3 border-t pt-4 text-muted-foreground">
            {/* Somebody who comes back knows this already. */}
            {flow === 'sign-up' ? (
              <>
                <p className="text-pretty">
                  Next: connect your Mac. The Dashboard shows you how.
                </p>
                <p className="text-pretty">
                  A file that you opened on your Mac is a category here, with
                  the name of the file.
                </p>
              </>
            ) : null}
            <SignInHelp topic={flow} />
            <p className="flex flex-wrap gap-x-4">
              <Link href="/download" className={LINK_CLASS}>
                Get CoreLive for Mac
              </Link>
              <Link href="/privacy" className={LINK_CLASS}>
                Privacy
              </Link>
            </p>
          </div>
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
