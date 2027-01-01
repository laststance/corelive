'use client'

import { SignIn, SignUp } from '@clerk/nextjs'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { match, P } from 'ts-pattern'

import { Button } from '@/components/ui/button'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useFormCare, type FormTrouble } from '@/hooks/useFormCare'
import { cn } from '@/lib/utils'

import type { AuthFlow } from './authFlow'
import { AuthLoading } from './AuthLoading'
import { reloadWithNames, type TypedNames } from './typedNames'

/** Where Clerk's form lives. */
const ADDRESSES: Readonly<Record<AuthFlow, string>> = {
  'sign-in': '/login',
  'sign-up': '/sign-up',
}

/**
 * Clerk's own form, for the steps that ours does not know: a second factor, a task of the account, and whatever
 * the settings of the service ask for one day.
 *
 * {@link AuthPage} shows it below `/login/…` and `/sign-up/…`. `forceRedirectUrl` (not fallback) makes
 * `?redirect_url=/skill-tree` beat the env-level NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL (/home)
 * deterministically.
 * @param nextPath - Where somebody goes at the end.
 * @param names - What was typed before a reload. Clerk puts it into its fields.
 * @param onMove - Hears each address that Clerk's form goes to, because only the form itself notices.
 * @param isElsewhere - The page has another address than Clerk's form, so the form is opened at its own.
 * @example <ClerkSteps flow="sign-in" nextPath="/home" />
 */
export function ClerkSteps({
  flow,
  nextPath,
  names = {},
  onMove,
  isElsewhere = false,
}: {
  flow: AuthFlow
  nextPath: string
  names?: TypedNames
  onMove: (path: string) => void
  isElsewhere?: boolean
}) {
  useInitialEffect(() => {
    if (isElsewhere)
      window.location.replace(
        `${ADDRESSES[flow]}?${new URLSearchParams({ redirect_url: nextPath }).toString()}`,
      )
  })
  // Clerk changes the address at every step, so it is read once.
  const [forceRedirectUrl] = useState(nextPath)
  const initialValues = Object.keys(names).length > 0 ? names : undefined
  const [report, setReport] = useState<{
    trouble: FormTrouble
    place: Element | null
  } | null>(null)
  const [hint, setHint] = useState('')
  const formRef = useFormCare(
    (trouble, place) => setReport(trouble === null ? null : { trouble, place }),
    setHint,
  )
  useInitialEffect(() => {
    const root = formRef.current
    if (!root) return
    // Every step is drawn anew, and the address has changed by then.
    const observer = new MutationObserver(() =>
      onMove(window.location.pathname),
    )
    observer.observe(root, { childList: true, subtree: true })
    return (): void => observer.disconnect()
  })
  const reload = (): void => reloadWithNames(formRef.current)
  // Clerk loads the form itself after its script, and draws nothing until it is there.
  const fallback = <AuthLoading flow={flow} isLeaving={false} />
  if (isElsewhere) return fallback

  return (
    <div>
      <div ref={formRef}>
        {flow === 'sign-up' ? (
          <SignUp
            path="/sign-up"
            forceRedirectUrl={forceRedirectUrl}
            initialValues={initialValues}
            fallback={fallback}
          />
        ) : (
          <SignIn
            forceRedirectUrl={forceRedirectUrl}
            initialValues={initialValues}
            fallback={fallback}
          />
        )}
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
 * {@link ClerkSteps} shows it after {@link useFormCare} has waited long enough.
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
