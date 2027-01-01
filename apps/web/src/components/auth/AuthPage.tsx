'use client'

import { useUser } from '@clerk/nextjs'
import { usePathname, useRouter } from 'next/navigation'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useMounted } from '@/hooks/use-mounted'
import { resolvePostLoginPath } from '@/lib/resolvePostLoginPath'

import type { AuthFlow } from './authFlow'
import { AuthFrame } from './AuthFrame'
import { AuthLoading } from './AuthLoading'
import { ClerkSteps } from './ClerkSteps'
import { ElectronLoginForm, useIsElectron } from './ElectronLoginForm'
import { ElectronSignUpForm } from './ElectronSignUpForm'
import { GoogleReturn } from './GoogleReturn'
import { readMacState } from './macSignIn'
import { NeedsStorage } from './NeedsStorage'
import { readAuthQuery } from './readAuthQuery'
import { SignInForm } from './SignInForm'
import { SignInProgress } from './SignInProgress'
import { SignUpForm } from './SignUpForm'
import { dropTakenNames, readWaitingNames } from './typedNames'

/** The way back: with `false`, Clerk's own form stands on every step again, also for the Mac app. */
const USES_OUR_FORMS: boolean = true

/** The steps that our own forms know. Everything else below `/login` and `/sign-up` belongs to Clerk's form. */
const OUR_STEPS: Readonly<Record<AuthFlow, readonly string[]>> = {
  'sign-in': ['/login'],
  'sign-up': ['/sign-up', '/sign-up/continue'],
}

/** Where Google sends people back to, below the address of each form. */
const GOOGLE_RETURN = '/sso-callback'

/** The address never changes while a form stands there, apart from what comes behind the `#`. */
const neverChanges = (): (() => void) => () => undefined

/**
 * The whole `/login` or `/sign-up` page.
 *
 * Without cookies and storage Clerk never finishes loading, so that is said first. A browser gets our own
 * form, and Clerk's for the steps that ours does not know. An old window of the Mac app gets another one,
 * because Google refuses to sign in inside of it.
 * @param flow - Which of the two pages this is.
 * @example <AuthPage flow="sign-in" />
 */
export function AuthPage({ flow }: { flow: AuthFlow }) {
  const query = useSyncExternalStore(neverChanges, readAuthQuery, () => '')
  const nextPath = useSyncExternalStore(
    neverChanges,
    () => resolvePostLoginPath(readAuthQuery(), window.location.origin),
    () => resolvePostLoginPath('', ''),
  )
  const isBackFromGoogle = (usePathname() ?? '').endsWith(GOOGLE_RETURN)
  const isMounted = useMounted()
  // It is a page of its own, with the look of the other steps that go on by themselves. Clerk goes on with what it
  // gets first, and the prepared page does not know yet where somebody wants to go.
  if (isBackFromGoogle && USES_OUR_FORMS)
    return isMounted ? <GoogleReturn nextPath={nextPath} /> : <SignInProgress />
  return (
    <AuthFrame article={flow === 'sign-up' ? '/help/account' : undefined}>
      <NeedsStorage>
        <AuthForm flow={flow} nextPath={nextPath} query={query} />
      </NeedsStorage>
    </AuthFrame>
  )
}

/**
 * Shows the form, or takes a person who is signed in to the page they came for.
 *
 * Somebody who was signed in before gets a new document, because only a full request runs Clerk's middleware
 * with the new cookies. A soft change can come back to this page after a failed handshake. After our form it is
 * a soft change, as Clerk documents it: Clerk reads this page again at that moment, and Safari takes that
 * for a reason to stop a new document and to load this page in its place.
 * `/oauth/start` renders it too, with the end of the Mac app's sign-in as the next page.
 * @param nextPath - Where somebody goes after the form.
 * @param query - The query of this page, for the links to the other form.
 * @param googleReturn - Where Google sends people back to when something is missing; Clerk's form, without it.
 * @param onSignedIn - Hears that this very form has signed somebody in.
 * @example <AuthForm flow="sign-up" nextPath="/home" query="" />
 */
export function AuthForm({
  flow,
  nextPath,
  query,
  googleReturn,
  onSignedIn,
}: {
  flow: AuthFlow
  nextPath: string
  query: string
  googleReturn?: string
  onSignedIn?: () => void
}): ReactNode {
  const isElectron = useIsElectron()
  const isMounted = useMounted()
  const { user, isLoaded } = useUser()
  // Without a page there is no address either, for example in a test.
  const opened = usePathname() ?? ''
  /** Clerk's form changes the address without telling Next.js, when it goes back to the beginning. */
  const [returned, setReturned] = useState<string | null>(null)
  const pathname = returned ?? opened
  const [names] = useState(() => (isBrowser() ? readWaitingNames(flow) : {}))
  useInitialEffect(() => dropTakenNames(flow))
  const router = useRouter()
  /** An account with a task is not in yet: Clerk's form asks for the task first. */
  const isIn = isLoaded && Boolean(user) && !/\/tasks(\/|$)/.test(pathname)
  /** The form and the news that somebody is signed in both lead on, and the first one wins. */
  const isLeaving = useRef(false)
  useCycleEffect(() => {
    if (!isIn || isLeaving.current) return
    const macState = USES_OUR_FORMS ? readMacState(nextPath) : null
    // An account that this form has not signed in is no choice for the Mac, so that page asks first.
    window.location.replace(
      macState === null
        ? nextPath
        : `/oauth/start?${new URLSearchParams({ provider: 'google', state: macState }).toString()}`,
    )
  }, [user, isLoaded])

  if (isIn) return <AuthLoading flow={flow} isLeaving />
  if (isElectron) return <ElectronForm flow={flow} />
  const isOurs =
    USES_OUR_FORMS &&
    (googleReturn !== undefined ||
      (OUR_STEPS[flow].includes(pathname) && !query.includes('form=service')))
  // Clerk's form goes on with the address that it gets first, and the prepared page does not know it yet.
  if (!isOurs && !isMounted)
    return <AuthLoading flow={flow} isLeaving={false} />
  if (!isOurs)
    return (
      <ClerkSteps
        flow={flow}
        nextPath={nextPath}
        names={names}
        onMove={(path) => {
          if (USES_OUR_FORMS && OUR_STEPS[flow].includes(path))
            setReturned(path)
        }}
        // Clerk's form only works below its own address, and `/oauth/start` is another one.
        isElsewhere={googleReturn !== undefined}
      />
    )

  const next = new URLSearchParams({ redirect_url: nextPath }).toString()
  const shared = {
    nextPath,
    names,
    macState: readMacState(nextPath),
    onDone: (url: string): void => {
      isLeaving.current = true
      onSignedIn?.()
      // Safari forgets a sign-in early, unless the way leads over the server of Clerk, which has another address.
      if (url.startsWith('http')) window.location.assign(url)
      else router.push(url)
    },
    // A new document, because Clerk's form reads the next page once, and a soft change still shows it the old address.
    onLeave: (path: string): void =>
      window.location.assign(`${path}${path.includes('?') ? '&' : '?'}${next}`),
  }
  return flow === 'sign-in' ? (
    <SignInForm
      {...shared}
      googleReturn={googleReturn ?? `/login${GOOGLE_RETURN}?${next}`}
      signUpHref={`/sign-up${query}`}
    />
  ) : (
    <SignUpForm
      {...shared}
      isAfterGoogle={pathname === '/sign-up/continue'}
      googleReturn={googleReturn ?? `/sign-up${GOOGLE_RETURN}?${next}`}
      signInHref={`/login${query}`}
    />
  )
}

/** Tells the browser from the server, which prepares the same page for everybody.
 * @example isBrowser() // => false while the page is prepared
 */
const isBrowser = (): boolean => typeof window !== 'undefined'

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
