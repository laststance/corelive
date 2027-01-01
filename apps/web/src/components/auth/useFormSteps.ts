import { useEffect, useEffectEvent, useRef, useState } from 'react'

import type { ClerkCall } from './authAnswers'
import { readAuthQuery } from './readAuthQuery'
import { noteSending, type SentCode } from './sentCode'

/** What the address shows on every step after the first one. It names no step, because only Clerk knows which one
 * a sign-in has reached. */
const LATER_STEP = '#next'

const isLater = (): boolean => window.location.hash === LATER_STEP

/**
 * Keeps the step of a form, and lets the buttons Back and Forward of the browser change it.
 *
 * The steps of a sign-in are no pages of their own, and each one belongs to the place where Clerk was when it opened.
 * A refused password is enough to begin another sign-in, and after that no code of the one before works any more.
 * So Forward returns to a step only as long as Clerk is still at its place. Otherwise, and after a reload, which a
 * phone makes by itself when somebody comes back from the mail, it takes the step that Clerk is at now.
 * {@link SignInForm} and {@link SignUpForm} use it.
 * @param first - The step that the form starts with, and that Back returns to.
 * @param isAsking - Whether Clerk is being asked for something. On the first step that begins another sign-in, which
 * ends the one of the later step. So Forward does nothing until the answer is there.
 * @param onLeave - Runs when somebody leaves a step with Back or Forward, before the other one shows.
 * @param readPlace - Names the sign-in or sign-up that is open, and how far it has come. Clerk replaces its object,
 * so each render gives a new function.
 * @param findStep - Finds the step that Clerk is at, or null when the sign-in has to begin anew.
 * @returns
 * - `step`, `goTo` and `goBack`: the step, the way to another one, and the way to the first
 * - `sending`: wraps a call that sends a code. The step of its sign-in hears when the code has left, also when nobody
 * waits for the answer any more, because the code before it stops working all the same
 * - `markUsedUp`: the code that was checked at a time is refused, so a new one can come at once
 * - `resume`: called when Clerk is there; the first time it opens the step that a reload has closed. It says whether a
 * later step is open
 * @example
 * const { step, goTo, goBack, resume } = useFormSteps<Step>({ name: 'start' }, {
 *   isAsking: asks.asking !== null,
 *   onLeave: asks.leave,
 *   readPlace: () => `${signIn.id} ${signIn.status}`,
 *   findStep: () => readOpenStep(signIn),
 * })
 */
export function useFormSteps<Step extends { name: string; sent?: SentCode }>(
  first: Step,
  {
    isAsking,
    onLeave,
    readPlace,
    findStep,
  }: {
    isAsking: boolean
    onLeave: () => void
    readPlace: () => string
    findStep: () => Step | null
  },
): {
  step: Step
  goTo: (step: Step) => void
  goBack: () => void
  sending: (call: ClerkCall) => ClerkCall
  markUsedUp: (checkedAt: number) => void
  resume: () => boolean
} {
  const [step, setStep] = useState(first)
  /** The step that Forward returns to, and where Clerk was then. */
  const later = useRef<{ step: Step; place: string } | null>(null)
  const hasResumed = useRef(false)

  /** Changes what is known of the code of one sign-in. By now somebody can be at another one, which stays as it is. */
  const changeSent = (
    place: string,
    change: (sent: SentCode) => SentCode,
  ): void => {
    const old = later.current
    if (!old?.step.sent || old.place !== place) return
    const next = { ...old.step, sent: change(old.step.sent) }
    later.current = { step: next, place }
    setStep((shown) => (shown === old.step ? next : shown))
  }
  /** Shows the later step that the address asks for, or takes the sign away when there is none any more. */
  const showLater = (): void => {
    const place = readPlace()
    // Before its script is there, Clerk knows nothing.
    if (hasResumed.current && later.current?.place !== place) {
      const found = findStep()
      later.current = found && { step: found, place }
    }
    if (later.current) setStep(later.current.step)
    else
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      )
  }
  const follow = useEffectEvent(() => {
    if (isLater() && step.name === first.name && isAsking) return
    onLeave()
    if (isLater()) showLater()
    else setStep(first)
  })
  useEffect(() => {
    const listen = (): void => {
      follow()
    }
    window.addEventListener('popstate', listen)
    return (): void => window.removeEventListener('popstate', listen)
  }, [])

  return {
    step,
    goTo: (next): void => {
      // One entry for all later steps, so that one press on Back is enough.
      // Clerk's links keep the next page behind the `#`, which is needed for the step now.
      if (!isLater())
        window.history.pushState(null, '', `${readAuthQuery()}${LATER_STEP}`)
      later.current = { step: next, place: readPlace() }
      setStep(next)
    },
    goBack: (): void => {
      onLeave()
      if (isLater()) window.history.back()
      else setStep(first)
    },
    sending: (call) => async () => {
      const place = readPlace()
      const answer = await call()
      if (!answer.error)
        changeSent(place, (sent) => noteSending(null, 'at' in sent))
      return answer
    },
    markUsedUp: (checkedAt): void =>
      changeSent(readPlace(), (sent) =>
        // One that left meanwhile is not the one that was checked.
        'at' in sent && sent.at <= checkedAt ? { ...sent, at: 0 } : sent,
      ),
    resume: (): boolean => {
      if (!hasResumed.current) {
        hasResumed.current = true
        if (isLater()) showLater()
      }
      return isLater() && later.current !== null
    },
  }
}
