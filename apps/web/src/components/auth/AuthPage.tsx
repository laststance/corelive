'use client'

import { SignIn, SignUp, useUser } from '@clerk/nextjs'
import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { match, P } from 'ts-pattern'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useFormCare, type FormTrouble } from '@/hooks/useFormCare'
import { resolvePostLoginPath } from '@/lib/resolvePostLoginPath'
import { cn } from '@/lib/utils'

import type { AuthFlow } from './authFlow'
import { AuthFrame } from './AuthFrame'
import { AuthLoading } from './AuthLoading'
import { ElectronLoginForm, useIsElectron } from './ElectronLoginForm'
import { ElectronSignUpForm } from './ElectronSignUpForm'
import { NeedsStorage } from './NeedsStorage'

const TypedNamesSchema = z.object({
  emailAddress: z.string().optional(),
  username: z.string().optional(),
})
type TypedNames = z.infer<typeof TypedNamesSchema>
const KeptNamesSchema = z.object({
  names: TypedNamesSchema,
  until: z.number(),
})

/**
 * What the link from one form to the other takes along. The next form empties it at once, and so do
 * typing and a few seconds, because the link can also be opened in another tab or not at all. A name
 * must never wait here for the next person at a shared computer.
 */
let handedOver: { names: TypedNames; until: number } = { names: {}, until: 0 }
/** What stood in each form when somebody left it by its link, for the way back. Typing in the other form ends it. */
let leftBehind: Partial<Record<AuthFlow, typeof handedOver>> = {}

/** Where the names wait while this page loads again. The page empties it as soon as it is back. */
const RELOAD_KEY = 'corelive.typed-names'
/** Longer than the change from one form to the other takes. */
const HANDED_OVER_FOR_MS = 5_000
/** Longer than a page takes on a slow connection. After that it may be somebody else. */
const KEPT_FOR_MS = 60_000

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
 * Loads the page again after a request that got stuck, and keeps the typed names for the new form.
 * @param form - The form that is on screen; its password is left out.
 * @example reloadWithNames(form)
 */
function reloadWithNames(form: HTMLElement | null): void {
  try {
    if (form)
      window.sessionStorage.setItem(
        RELOAD_KEY,
        JSON.stringify({
          names: readTypedNames(form),
          until: Date.now() + KEPT_FOR_MS,
        }),
      )
  } catch {
    // Without storage the names have to be typed again.
  }
  window.location.reload()
}

/** Takes the names that {@link reloadWithNames} has kept, so that they wait for nobody else.
 * @example takeKeptNames() // => { names: { username: 'hana_k' }, until: 1798765200000 }
 */
function takeKeptNames(): typeof handedOver | null {
  try {
    const kept: unknown = JSON.parse(
      window.sessionStorage.getItem(RELOAD_KEY) ?? 'null',
    )
    window.sessionStorage.removeItem(RELOAD_KEY)
    return KeptNamesSchema.parse(kept)
  } catch {
    return null
  }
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
  const [report, setReport] = useState<{
    trouble: FormTrouble
    place: Element | null
  } | null>(null)
  const [hint, setHint] = useState('')
  const formRef = useFormCare(
    (trouble, place) => setReport(trouble === null ? null : { trouble, place }),
    setHint,
  )
  // Clerk's form comes later, after its script. Without a form, for a person who is signed in, nothing stays.
  useInitialEffect(() => {
    handedOver = takeKeptNames() ?? handedOver
  })

  useCycleEffect(() => {
    if (isLoaded && user) {
      window.location.replace(
        resolvePostLoginPath(readAuthQuery(), window.location.origin),
      )
    }
  }, [user, isLoaded])

  const reload = (): void => reloadWithNames(formRef.current)

  return (
    // A form that cannot load needs no room; its help would stand below the screen.
    <div
      className={cn(
        FORM_HEIGHT[flow],
        // The steps after the first one are shorter, and so is the help when no form comes.
        'has-[.cl-card:not(.cl-signIn-start,.cl-signUp-start)]:min-h-0 has-[[data-auth-unavailable]]:min-h-0',
      )}
    >
      <div
        ref={formRef}
        onInput={() => {
          handedOver = { names: {}, until: 0 }
          leftBehind = {}
        }}
        onClickCapture={({ target, currentTarget }) => {
          // Clerk's link to the other form.
          if (
            target instanceof Element &&
            target.closest('.cl-footerActionLink')
          ) {
            const names = readTypedNames(currentTarget)
            handedOver = { names, until: Date.now() + HANDED_OVER_FOR_MS }
            leftBehind[flow] = { names, until: Date.now() + KEPT_FOR_MS }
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
      {/* The red sentence below a field is drawn by a style, so this one is read out. */}
      <p aria-live="polite" className="sr-only">
        {hint}
      </p>
      {match(report)
        .with(null, () => null)
        .with({ place: P.nonNullable }, ({ trouble, place }) =>
          createPortal(
            <FormTroubleText
              trouble={trouble}
              button={
                place.closest('form')?.querySelector('.cl-formButtonPrimary')
                  ?.textContent
              }
              onReload={reload}
            />,
            place,
          ),
        )
        .otherwise(({ trouble }) => (
          <FormTroubleText trouble={trouble} onReload={reload} />
        ))}
    </div>
  )
}

/**
 * Says right below the pressed button that no answer came, and which button to press again.
 * {@link AuthForm} shows it after {@link useFormCare} has waited long enough.
 * @param button - What the button of the form says, when it is not "Continue".
 * @param onReload - Loads the page again, for a form that is locked.
 * @example <FormTroubleText trouble="google" onReload={reload} />
 */
function FormTroubleText({
  trouble,
  button,
  onReload,
}: {
  trouble: FormTrouble
  button?: string | null
  onReload: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  // On a phone the keyboard leaves little room, and the text can stand below it.
  useInitialEffect(() => {
    // New browsers answer with a promise, which must not become the clean-up of this effect.
    void ref.current?.scrollIntoView({ block: 'nearest' })
  })
  return (
    <div
      ref={ref}
      // Waiting is no failure yet, so it does not interrupt what a screen reader says.
      role={trouble === 'slow' ? 'status' : 'alert'}
      className={cn(
        // Clerk's form has a wide gap below its button.
        'type-small scroll-mb-4 space-y-2 text-pretty text-left [form_&]:-mt-5',
        trouble === 'slow' ? 'text-muted-foreground' : 'text-destructive',
      )}
    >
      <p>
        {match(trouble)
          .with(
            'slow',
            () =>
              'This takes longer than usual. You can wait, or reload the page. Names stay in the form, a password does not.',
          )
          .with(
            'stuck',
            () => 'There was no answer. Reload the page, then try again.',
          )
          .with(
            'refused',
            () =>
              'That did not work, and no reason came. It is not your connection. Press the button again, or reload the page.',
          )
          .with(
            'code',
            () =>
              'No code was sent yet. Check your connection, then send a new one.',
          )
          .with(
            'google',
            () =>
              'There was no answer. Check your connection, then press “Continue with Google” again.',
          )
          .with(
            'form',
            () =>
              `There was no answer. Check your connection, then press ${button && button !== 'Continue' ? `“${button}”` : 'Continue'} again. What you typed is still there.`,
          )
          .exhaustive()}
      </p>
      {trouble === 'slow' || trouble === 'stuck' ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-foreground"
          onClick={onReload}
        >
          Reload the page
        </Button>
      ) : null}
    </div>
  )
}

/** Room of each form, so that nothing below it moves when the form arrives. */
const FORM_HEIGHT: Record<AuthFlow, string> = {
  'sign-in': 'min-h-[27.5rem] pointer-coarse:min-h-[30.5rem]',
  'sign-up': 'min-h-[43.5rem] pointer-coarse:min-h-[49.75rem]',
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
  const [names, setNames] = useState(() => {
    const now = Date.now()
    const left = leftBehind[flow]
    const typed = {
      ...(now < handedOver.until ? handedOver.names : {}),
      ...(left && now < left.until ? left.names : {}),
    }
    return Object.keys(typed).length > 0 ? { initialValues: typed } : {}
  })
  useInitialEffect(() => {
    handedOver = { names: {}, until: 0 }
    delete leftBehind[flow]
  })
  /** What stood in the first step when it was sent. "Change" on a later step would open it empty. */
  const sentRef = useRef<TypedNames>({})
  // Clerk loads the form itself after its script, and draws nothing until it is there.
  const props = {
    forceRedirectUrl: nextPath,
    fallback: <AuthLoading flow={flow} isLeaving={false} />,
    ...names,
  }
  if (flow === 'sign-up') return <SignUp path="/sign-up" {...props} />
  return (
    <div
      className="contents"
      onSubmitCapture={({ currentTarget }) => {
        const sent = readTypedNames(currentTarget)
        if (Object.keys(sent).length > 0) sentRef.current = sent
      }}
      onClickCapture={({ target }) => {
        if (
          target instanceof Element &&
          target.closest('.cl-identityPreviewEditButton')
        )
          setNames({ initialValues: sentRef.current })
      }}
    >
      <SignIn {...props} />
    </div>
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
