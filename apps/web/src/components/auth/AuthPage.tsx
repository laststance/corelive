'use client'

import { SignIn, SignUp, useUser } from '@clerk/nextjs'
import { useState, type ReactNode } from 'react'
import { match } from 'ts-pattern'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useFormCare } from '@/hooks/useFormCare'
import { resolvePostLoginPath } from '@/lib/resolvePostLoginPath'

import type { AuthFlow } from './authFlow'
import { AuthFrame } from './AuthFrame'
import { AuthLoading } from './AuthLoading'
import { ElectronLoginForm, useIsElectron } from './ElectronLoginForm'
import { ElectronSignUpForm } from './ElectronSignUpForm'
import { NeedsStorage } from './NeedsStorage'

type TypedNames = { emailAddress?: string; username?: string }

/**
 * What the link from one form to the other takes along. The next form empties it at once, and so do
 * typing and a few seconds, because the link can also be opened in another tab or not at all. A name
 * must never wait here for the next person at a shared computer.
 */
let handedOver: { names: TypedNames; until: number } = { names: {}, until: 0 }
/** Longer than the change from one form to the other takes. */
const HANDED_OVER_FOR_MS = 5_000

/** Reads the address or the username that is typed right now. A password is never read.
 * @example readTypedNames(form) // => { emailAddress: 'hana@example.com' }
 */
function readTypedNames(form: HTMLElement): TypedNames {
  const read = (name: string): string =>
    form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value ?? ''
  // The sign-in form has one field for both.
  const either = read('identifier')
  const names = {
    emailAddress: read('emailAddress') || (either.includes('@') ? either : ''),
    username: read('username') || (either.includes('@') ? '' : either),
  }
  return Object.fromEntries(Object.entries(names).filter(([, name]) => name))
}

/**
 * The whole `/login` or `/sign-up` page.
 *
 * Without cookies and storage Clerk never finishes loading, so that is said first. A browser gets Clerk's
 * form. An old window of the Mac app gets our own form, because Google refuses to sign in inside of it.
 * @param flow - Which of the two pages this is.
 * @example <AuthPage flow="sign-in" />
 */
export function AuthPage({ flow }: { flow: AuthFlow }) {
  return (
    <AuthFrame flow={flow}>
      <NeedsStorage>
        <AuthForm flow={flow} />
      </NeedsStorage>
    </AuthFrame>
  )
}

/**
 * Shows the form, or takes a person who is signed in to the page they came for.
 *
 * It loads a new document and does not route softly, because only a full request runs Clerk's middleware
 * with the new cookies. A soft change can come back to this page after a failed handshake.
 * @example <AuthForm flow="sign-up" />
 */
function AuthForm({ flow }: { flow: AuthFlow }): ReactNode {
  const isElectron = useIsElectron()
  const { user, isLoaded } = useUser()
  const [isUnanswered, setIsUnanswered] = useState(false)
  const formRef = useFormCare(setIsUnanswered)

  useCycleEffect(() => {
    if (isLoaded && user) {
      window.location.replace(
        resolvePostLoginPath(readAuthQuery(), window.location.origin),
      )
    }
  }, [user, isLoaded])

  return (
    <div className={FORM_HEIGHT[flow]}>
      {isUnanswered ? (
        <p
          role="alert"
          className="type-small mb-6 rounded-md border border-destructive p-3 text-destructive"
        >
          There was no answer. Check your connection, then press the button
          again. What you typed is still there.
        </p>
      ) : null}
      <div
        ref={formRef}
        onInput={() => {
          handedOver = { names: {}, until: 0 }
        }}
        onClickCapture={({ target, currentTarget }) => {
          // Clerk's link to the other form.
          if (
            target instanceof Element &&
            target.closest('.cl-footerActionLink')
          )
            handedOver = {
              names: readTypedNames(currentTarget),
              until: Date.now() + HANDED_OVER_FOR_MS,
            }
        }}
      >
        {match({ isElectron, isWaiting: !isLoaded || Boolean(user) })
          .with({ isWaiting: true }, () => (
            <AuthLoading flow={flow} isLeaving={Boolean(user)} />
          ))
          .with({ isElectron: true }, () => <ElectronForm flow={flow} />)
          .otherwise(() => (
            <ClerkForm flow={flow} />
          ))}
      </div>
    </div>
  )
}

/** Room of each form, so that nothing below it moves when the form arrives. */
const FORM_HEIGHT: Record<AuthFlow, string> = {
  'sign-in': 'min-h-[27.25rem] pointer-coarse:min-h-[30.375rem]',
  'sign-up': 'min-h-[38.25rem] pointer-coarse:min-h-[42.25rem]',
}

/** Finds the query with `redirect_url`. Clerk's link from one form to the other puts it behind the `#`.
 * @example readAuthQuery() // => '?redirect_url=%2Fskill-tree' for /sign-up#/?redirect_url=%2Fskill-tree
 */
function readAuthQuery(): string {
  const { search, hash } = window.location
  if (new URLSearchParams(search).has('redirect_url')) return search
  const start = hash.indexOf('?')
  return start === -1 ? '' : hash.slice(start)
}

/**
 * Clerk's form for a browser. `forceRedirectUrl` (not fallback) makes `?redirect_url=/skill-tree` beat
 * the env-level NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL (/home) deterministically.
 * @example <ClerkForm flow="sign-in" />
 */
function ClerkForm({ flow }: { flow: AuthFlow }) {
  // It renders only in a browser, after Clerk loaded. Clerk changes the address at every step, so both are read once.
  const [nextPath] = useState(() =>
    resolvePostLoginPath(readAuthQuery(), window.location.origin),
  )
  const [names] = useState(() =>
    Date.now() < handedOver.until && Object.keys(handedOver.names).length > 0
      ? { initialValues: handedOver.names }
      : {},
  )
  useInitialEffect(() => {
    handedOver = { names: {}, until: 0 }
  })
  return flow === 'sign-in' ? (
    <SignIn forceRedirectUrl={nextPath} {...names} />
  ) : (
    <SignUp path="/sign-up" forceRedirectUrl={nextPath} {...names} />
  )
}

/** Our own form for a window of the Mac app, with the same words as Clerk's.
 * @example <ElectronForm flow="sign-in" />
 */
function ElectronForm({ flow }: { flow: AuthFlow }) {
  const isSignIn = flow === 'sign-in'
  return (
    <div className="space-y-6">
      <h1 className="type-h3">
        {isSignIn
          ? 'Sign in to CoreLive Dashboard'
          : 'Create a CoreLive Dashboard account'}
      </h1>
      {isSignIn ? <ElectronLoginForm /> : <ElectronSignUpForm />}
      <p className="type-small text-muted-foreground">
        {isSignIn ? 'No account yet? ' : 'Already have an account? '}
        <a
          href={isSignIn ? '/sign-up' : '/login'}
          className="rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {isSignIn ? 'Create account' : 'Sign in'}
        </a>
      </p>
    </div>
  )
}
