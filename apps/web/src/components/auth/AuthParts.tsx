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
import { useUpdateEffect } from '@/hooks/use-update-effect'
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
    const fields = [
      ...(ref.current?.querySelectorAll<HTMLInputElement>(
        'input:not([hidden])',
      ) ?? []),
    ]
    // A name that came along from the other form is done already.
    const field = fields.find(({ value }) => value === '') ?? fields[0]
    const title = ref.current?.querySelector('h1')
    if (hasMouse) (field ?? title)?.focus()
    else if (!isFirst) title?.focus()
  })
  return (
    <div ref={ref}>
      {count ? (
        <p className="mb-1 type-small text-muted-foreground">{count}</p>
      ) : null}
      <h1
        tabIndex={-1}
        className="type-h2 font-semibold text-balance outline-none"
      >
        {title}
      </h1>
      {sentence ? (
        <div className="mt-2 type-body text-pretty text-muted-foreground">
          {sentence}
        </div>
      ) : null}
      <div className="mt-6">{children}</div>
      <div className="mt-6 border-t pt-4 type-small text-muted-foreground">
        <SignInHelp topic={help} />
      </div>
    </div>
  )
}

/** The one way to ask Clerk, as the parts of a form get it. */
type Asks = ReturnType<typeof useAsk>

/**
 * A wide button that says while it waits.
 * @param isWaiting - Its own press is under way. The word stays, so that nobody wonders what was pressed.
 * @param isAsked - Its own press waits for the person. Faded, it would look as if another button had been pressed.
 * @param isBlocked - Another button waits, so a press would do nothing now.
 * @example <AuthButton isWaiting={asking === 'sign-in'}>Sign in</AuthButton>
 */
export function AuthButton({
  isWaiting,
  isAsked = false,
  isBlocked = false,
  children,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  isWaiting: boolean
  isAsked?: boolean
  isBlocked?: boolean
}) {
  return (
    <Button
      type="submit"
      className={cn(
        'w-full',
        isBlocked && !isWaiting && !isAsked && 'opacity-50',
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

/** What a press on "Continue with Google" is called. */
const GOOGLE: readonly string[] = ['google']

/** Whether the person is asked to prove that they are one, for one of these presses. Then its button does not turn,
 * and does not fade either.
 * @example isAskedFor(['google'], asks) // => true while the check of Cloudflare stands below "Continue with Google"
 */
export const isAskedFor = (
  presses: readonly string[],
  { asking, pressed }: Asks,
): boolean => asking === PROOF && presses.includes(pressed ?? '')

/**
 * The place for Clerk's check for a person. Clerk finds it by its name, so only one may have the name at a time: the
 * one at the pressed button.
 * @param isHere - Whether the press that needs it belongs to the button beside it.
 * @param className - The room around the check, which Clerk sets for a place above the button.
 * @example <ProofPlace isHere={asks.pressed === 'google'} asks={asks} />
 */
export function ProofPlace({
  isHere,
  asks,
  className,
}: {
  isHere: boolean
  asks: Asks
  className?: string
}) {
  return (
    <div
      className={className}
      id={isHere ? 'clerk-captcha' : undefined}
      // The check can come after somebody has stopped.
      hidden={!isHere || asks.asking === null}
    />
  )
}

/** "Continue with Google", the news about it, and the line with "or" below it.
 * @param reason - Why Google did not work. It stands at the button that it is about.
 * @param buttonRef - For a sentence elsewhere that offers Google too, and then leads to this button.
 * @example <GoogleChoice asks={asks} buttonRef={googleRef} onPress={openGoogle} />
 */
export function GoogleChoice({
  asks,
  reason,
  buttonRef,
  onPress,
}: {
  asks: Asks
  reason?: string
  buttonRef: RefObject<HTMLButtonElement | null>
  onPress: () => void
}) {
  const { asking } = asks
  const isWaiting = asking === 'google'
  const isLast = useLastWay() === 'oauth_google'
  return (
    <>
      <AuthButton
        ref={buttonRef}
        type="button"
        variant="outline"
        isWaiting={isWaiting}
        isAsked={isAskedFor(GOOGLE, asks)}
        isBlocked={asking !== null}
        onClick={onPress}
        className="relative"
      >
        {isWaiting ? null : <GoogleMark className="size-4" />}
        Continue with Google
        {isLast ? (
          <span className="absolute right-3 type-small font-normal text-muted-foreground">
            Last used
          </span>
        ) : null}
      </AuthButton>
      <ProofPlace
        isHere={asks.pressed === 'google'}
        asks={asks}
        className="mb-0! *:pt-2"
      />
      <AuthMessage
        presses={GOOGLE}
        label="Continue with Google"
        buttonRef={buttonRef}
        reason={reason}
        asks={asks}
        className="mt-1 min-h-5"
      />
      <div className="mt-1.5 mb-5 flex items-center gap-3 type-small text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  )
}

/**
 * The news about one button, right at it: why its press did not work, that it is the turn of the person, or that it
 * takes long, with a way to stop. Every button that asks Clerk has one, so nobody looks for news at another button.
 * @param presses - The names that {@link useAsk} has for the presses of this button and for what follows them.
 * @param label - What stands on the button, for the sentence that leads back to it.
 * @param buttonRef - The button. It gets the keyboard back after a stop.
 * @param reason - Why it did not work.
 * @param stopped - What is said after a stop, where the button cannot be pressed again at once.
 * @param canStop - Whether the wait can be stopped. A request that changes something for good has to be waited for.
 * @param className - The room of the message. Where its line is always free, no button moves when it comes.
 * @example <AuthMessage presses={['sign-in']} label="Sign in" buttonRef={ref} reason={reasonFor(null)?.text} asks={asks} />
 */
export function AuthMessage({
  presses,
  label,
  buttonRef,
  reason,
  stopped = `Press “${label}” to try again.`,
  canStop = true,
  asks,
  className = 'mt-2 min-h-5',
}: {
  presses: readonly string[]
  label: string
  buttonRef: RefObject<HTMLButtonElement | null>
  reason?: ReactNode
  stopped?: string
  canStop?: boolean
  asks: Asks
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const isHere = presses.includes(asks.pressed ?? '')
  const isPersonAsked = isAskedFor(presses, asks)
  const isSlow = isHere && asks.isSlow
  // The check can stand below the screen of a phone.
  useCycleEffect(() => {
    // New browsers answer with a promise, which must not become the clean-up of this effect.
    if (isPersonAsked) void ref.current?.scrollIntoView({ block: 'nearest' })
  }, [isPersonAsked])
  const hasStop = isPersonAsked || isSlow
  /** Whether the button that stops the wait had the keyboard when it went away. */
  const hadKeyboard = useRef(false)
  // A wait can end by itself. A refused field may have taken the keyboard already.
  useUpdateEffect(() => {
    if (
      !hasStop &&
      hadKeyboard.current &&
      document.activeElement === document.body
    )
      buttonRef.current?.focus()
  }, [hasStop])
  return (
    <div ref={ref} className={cn('type-small text-pretty', className)}>
      {reason && !isSlow ? (
        // A button in it is as high as a finger needs, and may not make the line higher.
        <div
          role="alert"
          className="text-destructive pointer-coarse:[&_button]:-my-3"
        >
          {reason}
        </div>
      ) : null}
      <div
        role="status"
        className="text-muted-foreground pointer-coarse:[&_button]:-my-3"
      >
        {hasStop ? (
          <>
            {isPersonAsked
              ? 'Tick the box above, and it goes on by itself.'
              : 'This takes longer than usual.'}{' '}
            {/* The last step signs somebody in, also after they have given up. */}
            {canStop && asks.asking !== 'finish' ? (
              <button
                // React takes the button out of the page right after this clean-up.
                ref={(button) => (): void => {
                  hadKeyboard.current = document.activeElement === button
                }}
                type="button"
                className={AUTH_LINK_CLASS}
                onClick={() => {
                  asks.stop()
                  // This button goes away.
                  buttonRef.current?.focus()
                }}
              >
                {isPersonAsked ? 'Stop' : 'Stop waiting'}
              </button>
            ) : null}
          </>
        ) : isHere && asks.hasStopped && !reason ? (
          `Stopped. ${stopped}`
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
    <div role="alert" className="mb-6 space-y-3 type-body text-pretty">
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
