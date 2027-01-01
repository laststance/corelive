'use client'

import { ClerkFailed, useClerk, useUser } from '@clerk/nextjs'
import { Loader2 } from 'lucide-react'
import {
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'

import { Button } from '@/components/ui/button'
import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { cn } from '@/lib/utils'

import { NOT_LOADED } from './authReasons'
import { GoogleMark } from './GoogleMark'
import { PROOF } from './isProofAsked'
import { SignInHelp, type HelpTopicName } from './SignInHelp'
import { reloadWithNames } from './typedNames'
import type { useAsk } from './useAsk'
import { useIsScriptBlocked } from './useIsScriptBlocked'
import { useTabTitle } from './useTabTitle'

/** A link or a small button in the text of the forms. */
export const AUTH_LINK_CLASS =
  'type-small rounded-sm text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-50 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'

/**
 * The title and the sentence of one step, above its form, and its help below.
 *
 * Every step starts with it, so the keyboard gets its place here: in the first field with a mouse, and at the
 * title on a phone, where the keyboard would cover half of the page before anybody asked for it.
 * @param title - What to do on this step. The tab is named after it too.
 * @param count - How far somebody is, such as "Step 1 of 2". It stands above the title.
 * @param help - The questions that people have on this very step. They stand below the form, folded.
 * @param isFirst - The first step of a page leaves the focus to the page on a phone, and the tab its name.
 * @example <AuthStep title="Check your email" sentence="We sent a code." help="code"><form /></AuthStep>
 */
export function AuthStep({
  title,
  sentence,
  count,
  isFirst = false,
  help,
  children,
}: {
  title: string
  sentence?: ReactNode
  count?: string
  isFirst?: boolean
  help: HelpTopicName
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useTabTitle(isFirst ? null : title)
  useInitialEffect(() => {
    const hasMouse = window.matchMedia('(pointer: fine)').matches
    const fields = [...(ref.current?.querySelectorAll('input') ?? [])]
    // A name that came along from the other form is done already.
    const field = fields.find(({ value }) => value === '') ?? fields[0]
    const title = ref.current?.querySelector('h1')
    if (hasMouse) (field ?? title)?.focus()
    else if (!isFirst) title?.focus()
  })
  return (
    <div ref={ref}>
      {count ? (
        <p className="type-small mb-1 text-muted-foreground">{count}</p>
      ) : null}
      <h1
        tabIndex={-1}
        className="type-h2 text-balance font-semibold outline-none"
      >
        {title}
      </h1>
      {sentence ? (
        <div className="type-body mt-2 text-pretty text-muted-foreground">
          {sentence}
        </div>
      ) : null}
      <div className="mt-6">{children}</div>
      <div className="type-small mt-6 border-t pt-4 text-muted-foreground">
        <SignInHelp topic={help} />
      </div>
    </div>
  )
}

/**
 * A wide button that says while it waits.
 * @param isWaiting - Its own press is under way. The word stays, so that nobody wonders what was pressed.
 * @param isBlocked - Another button waits, so a press would do nothing now.
 * @example <AuthButton isWaiting={asking === 'sign-in'}>Sign in</AuthButton>
 */
export function AuthButton({
  isWaiting,
  isBlocked = false,
  children,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  isWaiting: boolean
  isBlocked?: boolean
}) {
  return (
    <Button
      type="submit"
      className={cn(
        'w-full',
        isBlocked && !isWaiting && 'opacity-50',
        className,
      )}
      // A disabled button would lose the keyboard.
      aria-disabled={isWaiting || isBlocked}
      aria-busy={isWaiting}
      {...props}
    >
      {isWaiting ? (
        <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
      ) : null}
      {children}
    </Button>
  )
}

/**
 * Tells how somebody signed in to this browser the last time, as far as Clerk still knows.
 * @returns The name of Clerk for the way, or null before its script is there and after the browser forgot it.
 * @example useLastWay() // => 'oauth_google'
 */
export function useLastWay(): string | null {
  const clerk = useClerk()
  const { isLoaded } = useUser()
  return isLoaded ? (clerk.client?.lastAuthenticationStrategy ?? null) : null
}

/** "Continue with Google", a sentence about it, and the line with "or" below it.
 * @param reason - Why Google did not work. It stands at the button that it is about.
 * @param buttonRef - For a sentence elsewhere that offers Google too, and then leads to this button.
 * @example <GoogleChoice asking={asking} onPress={openGoogle} />
 */
export function GoogleChoice({
  asking,
  reason,
  buttonRef,
  onPress,
}: {
  asking: string | null
  reason?: string
  buttonRef?: RefObject<HTMLButtonElement | null>
  onPress: () => void
}) {
  const isWaiting = asking === 'google'
  const isLast = useLastWay() === 'oauth_google'
  return (
    <>
      <AuthButton
        ref={buttonRef}
        type="button"
        variant="outline"
        isWaiting={isWaiting}
        isBlocked={asking !== null}
        onClick={onPress}
        className="relative"
      >
        {isWaiting ? null : <GoogleMark className="size-4" />}
        Continue with Google
        {isLast ? (
          <span className="type-small absolute right-3 font-normal text-muted-foreground">
            Last used
          </span>
        ) : null}
      </AuthButton>
      {reason ? (
        <p
          role="alert"
          className="type-small mt-1.5 text-pretty text-destructive"
        >
          {reason}
        </p>
      ) : null}
      <div className="type-small my-5 flex items-center gap-3 text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  )
}

/**
 * What is said about the whole form, below its button, so that the button stays where it is: a reason, that it is
 * the turn of the person, or that it takes long, with a way to stop.
 * @param canStop - Whether the wait can be stopped. A request that changes something for good has to be waited for.
 * @example <AuthMessage reason={reasonFor(null)?.text} asks={asks} />
 */
export function AuthMessage({
  reason,
  canStop = true,
  asks: { asking, isSlow, hasStopped, stop },
}: {
  reason?: ReactNode
  canStop?: boolean
  asks: ReturnType<typeof useAsk>
}) {
  const ref = useRef<HTMLDivElement>(null)
  const isPersonAsked = asking === PROOF
  // The check comes above the button, and on a phone that can be below the screen.
  useCycleEffect(() => {
    // New browsers answer with a promise, which must not become the clean-up of this effect.
    if (isPersonAsked) void ref.current?.scrollIntoView({ block: 'nearest' })
  }, [isPersonAsked])
  return (
    <div ref={ref} className="type-small mt-2 min-h-5 text-pretty">
      {reason && !isSlow ? (
        // A button in it is as high as a finger needs, and may not make the line higher.
        <div
          role="alert"
          className="pointer-coarse:[&_button]:-my-3 text-destructive"
        >
          {reason}
        </div>
      ) : null}
      <div role="status" className="text-muted-foreground">
        {isPersonAsked || isSlow ? (
          <>
            {isPersonAsked
              ? 'Answer the question above, and it goes on by itself.'
              : 'This takes longer than usual.'}{' '}
            {/* The last step signs somebody in, also after they have given up. */}
            {canStop && asking !== 'finish' ? (
              <button
                type="button"
                className={AUTH_LINK_CLASS}
                onClick={() => {
                  stop()
                  // This button goes away, and the one above it is where somebody goes on.
                  const button = ref.current?.previousElementSibling
                  if (button instanceof HTMLElement) button.focus()
                }}
              >
                {isPersonAsked ? 'Stop' : 'Stop waiting'}
              </button>
            ) : null}
          </>
        ) : hasStopped && !reason ? (
          'Stopped. Press the button to try again.'
        ) : null}
      </div>
    </div>
  )
}

/**
 * Says that the sign-in service did not load, as soon as that is known, and not only after a press.
 *
 * The browser reports a blocked script at once. Clerk itself tries for ten seconds before it gives up.
 * @example <ServiceTrouble />
 */
export function ServiceTrouble() {
  const ref = useRef<HTMLDivElement>(null)
  const { isLoaded } = useUser()
  const isBlocked = useIsScriptBlocked()
  // Later on Clerk loads parts that our forms do not need, such as its own form.
  if (isLoaded) return null
  const words = (
    <div role="alert" className="type-body mb-6 space-y-3 text-pretty">
      <p>{NOT_LOADED.text}</p>
      <Button
        type="button"
        variant="outline"
        onClick={() => reloadWithNames(ref.current?.parentElement ?? null)}
      >
        Reload the page
      </Button>
    </div>
  )
  return (
    <div ref={ref}>
      {isBlocked ? words : <ClerkFailed>{words}</ClerkFailed>}
    </div>
  )
}
