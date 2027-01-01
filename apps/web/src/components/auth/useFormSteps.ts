import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { readAuthQuery } from './readAuthQuery'

/** What the address shows on every step after the first one. It names no step, because only Clerk knows which one
 * a sign-in has reached. */
const LATER_STEP = '#next'

const isLater = (): boolean => window.location.hash === LATER_STEP

/**
 * Keeps the step of a form, and lets the buttons Back and Forward of the browser change it.
 *
 * The steps of a sign-in are no pages of their own, and each one belongs to the sign-in of Clerk that it was opened
 * in. A refused password is enough to begin another one, and after that no code of the one before works any more.
 * So Forward returns to a step only as long as its sign-in is open. Otherwise, and after a reload, which a phone
 * makes by itself when somebody comes back from the mail, it takes the step that Clerk knows.
 * {@link SignInForm} and {@link SignUpForm} use it.
 * @param first - The step that the form starts with, and that Back returns to.
 * @param isAsking - Whether Clerk is being asked for something. On the first step that begins another sign-in, which
 * ends the one of the later step. So Forward does nothing until the answer is there.
 * @param onLeave - Runs when somebody leaves a step with Back or Forward, before the other one shows.
 * @param readAttempt - Names the sign-in or sign-up that is open. Clerk replaces its object, so each render gives a
 * new function.
 * @param findStep - Finds the open step in what Clerk knows, or null when the sign-in has to begin anew.
 * @returns
 * - `step`, `goTo` and `goBack`: the step, the way to another one, and the way to the first
 * - `keep`: puts a step in the place of the later one, and leaves somebody who has gone back where they are. Forward
 * then leads to it
 * - `resume`: called when Clerk is there; the first time it opens the step that a reload has closed. It says whether a
 * later step is open
 * @example
 * const { step, goTo, goBack, resume } = useFormSteps<Step>({ name: 'start' }, {
 *   isAsking: asks.asking !== null,
 *   onLeave: asks.leave,
 *   readAttempt: () => signIn.id,
 *   findStep: () => readOpenStep(signIn),
 * })
 */
export function useFormSteps<Step extends { name: string }>(
  first: Step,
  {
    isAsking,
    onLeave,
    readAttempt,
    findStep,
  }: {
    isAsking: boolean
    onLeave: () => void
    readAttempt: () => string | null | undefined
    findStep: () => Step | null
  },
): {
  step: Step
  goTo: (step: Step) => void
  goBack: () => void
  keep: (step: Step) => void
  resume: () => boolean
} {
  const [step, setStep] = useState(first)
  /** The step that Forward returns to, and the sign-in that it belongs to. */
  const later = useRef<{
    step: Step
    attempt: ReturnType<typeof readAttempt>
  } | null>(null)
  const hasResumed = useRef(false)

  /** Shows the later step that the address asks for, or takes the sign away when there is none any more. */
  const showLater = (): void => {
    const attempt = readAttempt()
    // Before its script is there, Clerk knows nothing.
    if (hasResumed.current && later.current?.attempt !== attempt) {
      const found = findStep()
      later.current = found && { step: found, attempt }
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
      later.current = { step: next, attempt: readAttempt() }
      setStep(next)
    },
    goBack: (): void => {
      onLeave()
      if (isLater()) window.history.back()
      else setStep(first)
    },
    keep: (next): void => {
      later.current = { step: next, attempt: readAttempt() }
      setStep((shown) => (shown.name === first.name ? shown : next))
    },
    resume: (): boolean => {
      if (!hasResumed.current) {
        hasResumed.current = true
        if (isLater()) showLater()
      }
      return isLater() && later.current !== null
    },
  }
}
