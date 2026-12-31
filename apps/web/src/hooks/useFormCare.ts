import { useRef, type RefObject } from 'react'

import { useInitialEffect } from './use-initial-effect'

/** What Clerk writes when it has an answer that is no next step. */
const ANSWER_SELECTOR =
  '.cl-formFieldErrorText, .cl-formFieldError, .cl-alert, .cl-otpCodeFieldErrorText'

/** After the button is ready again, a next step or a reason shows up well within this time. */
const ANSWER_WITHIN_MS = 1_200

/** Which step of the form is on screen. */
const readStep = (root: HTMLElement): string =>
  root.querySelector('.cl-headerTitle')?.textContent ?? ''

/**
 * Finishes what a form from another package leaves open: where the keyboard is, who reports an empty
 * field, and what a person hears when no answer comes.
 *
 * Clerk draws its forms late and again after every answer. Then the focus is on the page and not on the
 * field with the mistake, an empty field gets the bubble of the browser in place of the red text that all
 * other mistakes get, and a lost connection leaves no trace at all. {@link AuthPage} puts the ref around
 * Clerk's form.
 * @param onSilence - Receives true when a press on the button got no answer, and false at the next press.
 * @returns A ref for the element around the form.
 * @example
 * const formRef = useFormCare(setIsUnanswered)
 * <div ref={formRef}><SignIn /></div>
 */
export function useFormCare(
  onSilence: (isSilent: boolean) => void,
): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)

  useInitialEffect(() => {
    const root = ref.current
    if (!root) return
    // A keyboard on a phone would cover half of the page before anybody asked for it.
    const opensNoKeyboard = window.matchMedia('(pointer: fine)').matches
    let step: string | null = null
    /** The step whose button was pressed. The next one can arrive together with the end of the turning. */
    let askedStep = ''
    let wasLoading = false
    /** After an answer the first wrong field gets the focus once, wherever Clerk put it. */
    let awaitsReason = false
    let silenceTimer: ReturnType<typeof setTimeout> | undefined

    /** Gives the focus a place when a redraw has thrown it out. */
    const placeFocus = (isNewStep: boolean): void => {
      if (document.activeElement !== document.body) return
      const wrong = root.querySelector<HTMLElement>(
        'input[aria-invalid="true"]',
      )
      const field = root.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]):not([tabindex="-1"])',
      )
      const title = root.querySelector<HTMLElement>('.cl-headerTitle')
      if (wrong) wrong.focus()
      else if (!isNewStep) return
      else if (field && opensNoKeyboard) field.focus()
      else if (!field && title) {
        title.tabIndex = -1
        title.focus()
      }
    }

    /** Waits for an answer after the button stops turning, and reports when none comes. */
    const watchAnswer = (): void => {
      const isLoading = root.querySelector('.cl-loading') !== null
      if (isLoading && !wasLoading) {
        askedStep = readStep(root)
        clearTimeout(silenceTimer)
        onSilence(false)
      }
      if (!isLoading && wasLoading) {
        // Until now the old mistake was still in the page, hidden because its field had been corrected.
        for (const field of root.querySelectorAll('[data-edited]'))
          field.removeAttribute('data-edited')
        awaitsReason = true
        silenceTimer = setTimeout(() => {
          const hasAnswer =
            readStep(root) !== askedStep ||
            root.querySelector(ANSWER_SELECTOR) !== null
          if (hasAnswer) return
          onSilence(true)
          root.querySelector<HTMLElement>('input:not([type="hidden"])')?.focus()
        }, ANSWER_WITHIN_MS)
      }
      wasLoading = isLoading
    }

    const care = (): void => {
      for (const form of root.querySelectorAll('form')) form.noValidate = true
      for (const alert of root.querySelectorAll('.cl-alert:not([role])'))
        alert.setAttribute('role', 'alert')
      const nextStep = readStep(root)
      const isNewStep = nextStep !== '' && nextStep !== step
      for (const field of root.querySelectorAll(
        'input:not([autocapitalize])',
      )) {
        // A phone would write "Hana_k" and correct it into a word.
        field.setAttribute('autocapitalize', 'none')
        field.setAttribute('autocorrect', 'off')
        field.setAttribute('spellcheck', 'false')
      }
      root
        .querySelector('.cl-identityPreviewEditButton')
        ?.setAttribute('aria-label', 'Use another address')
      if (nextStep !== '') step = nextStep
      placeFocus(isNewStep)
      watchAnswer()
      const firstWrong = root.querySelector<HTMLElement>(
        'input[aria-invalid="true"]',
      )
      if (awaitsReason && firstWrong) {
        awaitsReason = false
        firstWrong.focus()
      }
    }

    const markEdited = ({ target }: Event): void => {
      if (target instanceof Element)
        target.closest('.cl-formField')?.setAttribute('data-edited', '')
    }

    const observer = new MutationObserver(care)
    observer.observe(root, {
      attributeFilter: ['aria-invalid', 'class', 'disabled'],
      childList: true,
      subtree: true,
    })
    root.addEventListener('input', markEdited)
    care()
    return (): void => {
      clearTimeout(silenceTimer)
      observer.disconnect()
      root.removeEventListener('input', markEdited)
    }
  })

  return ref
}
