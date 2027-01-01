import { useClerk, useUser } from '@clerk/nextjs'
import { isClerkAPIResponseError } from '@clerk/nextjs/errors'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { log } from '@/lib/logger'

import {
  describeAuthError,
  NOT_LOADED,
  STILL_NOT_LOADED,
  type AuthReason,
} from './authReasons'
import { dropProof, isProofAsked, PROOF } from './isProofAsked'
import { useIsScriptBlocked } from './useIsScriptBlocked'

/** After this time a person wonders whether anything happens. */
const SLOW_AFTER_S = 5
/** After this time nothing comes any more. */
const GIVES_UP_AFTER_S = 30

/** One thing that Clerk is asked for; `authAnswers.ts` makes them. */
type ClerkCall = () => Promise<{ error: unknown }>

/** Something that happens once, and that others wait for.
 * @example const script = makeSignal(); void script.hasArrived.then(go); script.arrive()
 */
function makeSignal(): { arrive: () => void; hasArrived: Promise<void> } {
  let arrive = (): void => undefined
  const hasArrived = new Promise<void>((resolve) => {
    arrive = resolve
  })
  return { arrive: (): void => arrive(), hasArrived }
}

/** Refusals that mean: this step is over already, or belongs to a sign-in that is no more. */
const BEHIND_CODES: ReadonlySet<string> = new Set([
  // The right password was taken, and the browser has its session.
  'session_exists',
  // The right code finished the sign-up.
  'client_state_invalid',
  // The right code was taken, and a new password is next.
  'verification_not_sent',
  'verification_already_verified',
])

/**
 * Whether Clerk is further than this page, because the answer to an earlier press got lost.
 * @example isPageBehind(error) // => true when the code was right before, and the browser has a session already
 */
function isPageBehind(error: unknown): boolean {
  return (
    error instanceof Error &&
    isClerkAPIResponseError(error) &&
    error.errors.some(({ code }) => BEHIND_CODES.has(code))
  )
}

/** Runs the calls in order and stops at the first one that does not work.
 * @param isOver - Whether the person still waits. Nothing new may be sent for somebody who has stopped.
 */
async function runInOrder(
  calls: ClerkCall[],
  isOver: () => boolean,
): Promise<AuthReason[] | null> {
  for (const call of calls) {
    if (isOver()) return []
    // Some methods of Clerk return their error, and some throw it.
    const error = await call().then(
      (answer) => answer.error,
      (thrown: unknown) => thrown,
    )
    // An answer that comes late may not touch what somebody does by now.
    if (isOver()) return []
    if (isPageBehind(error)) {
      // After a reload the form finds its step in what Clerk knows, and a signed-in person goes on.
      window.location.reload()
      return new Promise(() => undefined)
    }
    if (error) {
      log.warn('A step of the sign-in did not work:', error)
      return describeAuthError(error)
    }
  }
  return null
}

/**
 * Asks Clerk for one thing at a time, and always comes back with an end: it worked, or a reason.
 *
 * Every button of our forms goes through it. A press before the script of Clerk is there waits for it, so a form
 * works from the first moment.
 * @returns
 * - `ask`: null when all calls worked, and the reasons when one did not. An empty list means that there is nothing
 * to say: the person stopped it, or pressed while another press was under way, so no code is sent twice
 * - `asking`: the name of the press that waits, `PROOF` while the person is asked and no button may turn, or null
 * - `pressed`: the name of the newest press, also after its end, because news about it stand at its button
 * - `isSlow`: the answer takes longer than usual
 * - `hasStopped`: the last press was stopped, and nothing else has happened since
 * - `stop`: gives up waiting. An answer that comes later changes nothing any more
 * - `leave`: the same without a word, for somebody who has gone to another step
 * - `forgetStop`: takes the words about a stop away, for a press that ends before Clerk is asked
 * @example
 * const { ask, asking } = useAsk()
 * const reasons = await ask('sign-in', answeredSignIn(signIn, async () => signIn.password({ identifier, password })))
 */
export function useAsk(): {
  ask: (button: string, ...calls: ClerkCall[]) => Promise<AuthReason[] | null>
  asking: string | null
  pressed: string | null
  isSlow: boolean
  hasStopped: boolean
  stop: () => void
  leave: () => void
  forgetStop: () => void
} {
  const clerk = useClerk()
  const { isLoaded } = useUser()
  const [script] = useState(makeSignal)
  useCycleEffect(() => {
    if (isLoaded) script.arrive()
  }, [isLoaded])
  const [asking, setAsking] = useState<string | null>(null)
  const [pressed, setPressed] = useState<string | null>(null)
  const [isSlow, setIsSlow] = useState(false)
  const [hasStopped, setHasStopped] = useState(false)
  const isBlocked = useIsScriptBlocked()
  const clock = useRef<ReturnType<typeof setInterval> | null>(null)
  const giveUp = useRef<(reasons: AuthReason[]) => void>(() => undefined)
  const stopClock = (): void => {
    if (clock.current !== null) clearInterval(clock.current)
    clock.current = null
  }
  /** Each press gets a number. One that is not the newest any more is over. */
  const newest = useRef(0)
  const isGone = useRef(false)
  useInitialEffect(() => {
    isGone.current = false
    return (): void => {
      isGone.current = true
      newest.current += 1
      stopClock()
    }
  })

  /** Ends the waiting when nobody answers, or when the person has waited enough. */
  const waitForNobody = async (button: string): Promise<AuthReason[]> =>
    new Promise((resolve) => {
      giveUp.current = resolve
      let waited = 0
      clock.current = setInterval(() => {
        const isPersonAsked = isProofAsked()
        setAsking(isPersonAsked ? PROOF : button)
        if (isPersonAsked) return
        waited += 1
        if (waited === SLOW_AFTER_S) setIsSlow(true)
        if (waited === GIVES_UP_AFTER_S)
          resolve(clerk.loaded ? describeAuthError(null) : [NOT_LOADED])
      }, 1_000)
    })

  return {
    asking,
    pressed,
    isSlow,
    hasStopped,
    stop: (): void => {
      setHasStopped(true)
      giveUp.current([])
    },
    leave: (): void => {
      setHasStopped(false)
      giveUp.current([])
    },
    forgetStop: (): void => setHasStopped(false),
    ask: async (button, ...calls): Promise<AuthReason[] | null> => {
      if (clock.current !== null) return []
      setPressed(button)
      setHasStopped(false)
      // The page says so already, and a press that turns for half a minute would promise something.
      if (!isLoaded && (isBlocked || clerk.status === 'error'))
        return [STILL_NOT_LOADED]
      // A question that came after somebody stopped belongs to the press before.
      dropProof()
      // Clerk looks for the place of its check when it is called, and that place is at the pressed button.
      flushSync(() => setAsking(button))
      newest.current += 1
      const own = newest.current
      const run = async (): Promise<AuthReason[] | null> =>
        runInOrder(calls, () => newest.current !== own)
      const answer = isLoaded ? run() : script.hasArrived.then(run)
      const reasons = await Promise.race([answer, waitForNobody(button)])
      // The form has left the page, most often because somebody is signed in. Nothing may follow here any more.
      if (isGone.current) return new Promise(() => undefined)
      newest.current += 1
      stopClock()
      dropProof()
      setIsSlow(false)
      setAsking(null)
      return reasons
    },
  }
}
