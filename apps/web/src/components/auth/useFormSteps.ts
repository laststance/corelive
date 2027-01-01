import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { readAuthQuery } from './readAuthQuery'

/** What the address shows on every step after the first one. It names no step, because only Clerk knows which one
 * a sign-in has reached. */
const LATER_STEP = '#next'

const isLater = (): boolean => window.location.hash === LATER_STEP

/**
 * Keeps the step of a form, and lets the buttons Back and Forward of the browser change it.
 *
 * The steps of a sign-in are no pages of their own. After a reload, which a phone makes by itself when somebody
 * comes back from the mail, {@link useFormSteps} tells that a later step was open, and the form asks Clerk
 * which one. {@link SignInForm} and {@link SignUpForm} use it.
 * @param first - The step that the form starts with, and that Back returns to.
 * @param onLeave - Runs when somebody leaves a step with Back or Forward, before the other one shows.
 * @returns
 * - `step`, `goTo` and `goBack`: the step, the way to another one, and the way to the first
 * - `resume`: called once, when Clerk is there; it gets the step that a reload has closed, or null
 * @example const { step, goTo, goBack, resume } = useFormSteps<Step>({ name: 'start' })
 */
export function useFormSteps<Step extends { name: string }>(
  first: Step,
  onLeave: () => void,
): {
  step: Step
  goTo: (step: Step) => void
  goBack: () => void
  resume: (find: () => Step | null) => void
} {
  const [step, setStep] = useState(first)
  /** The step that Forward returns to. */
  const later = useRef<Step | null>(null)
  const hasResumed = useRef(false)
  /** Finds the open step in what Clerk knows. */
  const findStep = useRef<() => Step | null>(() => null)

  /** Shows the later step that the address asks for, or takes the sign away when there is none any more. */
  const showLater = (): void => {
    later.current ??= findStep.current()
    if (later.current) setStep(later.current)
    else
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      )
  }
  const follow = useEffectEvent(() => {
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
      later.current = next
      setStep(next)
    },
    goBack: (): void => {
      onLeave()
      if (isLater()) window.history.back()
      else setStep(first)
    },
    resume: (find): void => {
      if (hasResumed.current) return
      hasResumed.current = true
      findStep.current = find
      if (isLater()) showLater()
    },
  }
}
