import { useRef, type RefObject } from 'react'

import {
  checkSignUpField,
  SIGN_UP_NOTES,
} from '@/components/auth/checkSignUpField'

import { useInitialEffect } from './use-initial-effect'

/** What Clerk writes when it has an answer that is no next step. */
const ANSWER_SELECTOR =
  '.cl-formFieldErrorText, .cl-formFieldError, .cl-alert, .cl-otpCodeFieldErrorText'

/** After the button is ready again, a next step or a reason shows up well within this time. */
const ANSWER_WITHIN_MS = 1_200

/** After this time a person wonders whether anything happens. Clerk keeps every field locked meanwhile. */
const SLOW_AFTER_MS = 5_000

/** Clerk draws a mistake 100 ms after its answer. After this pause all of them are there. */
const ANSWER_SETTLES_MS = 180

/**
 * What a person has to hear about a press on a button of the form.
 * - `slow`: the answer takes very long, and the form is locked
 * - `google`: the button for Google got no answer
 * - `form`: the button of the form got none
 * - `stuck`: the request is lost, and the form stays locked
 */
export type FormTrouble = 'slow' | 'google' | 'form' | 'stuck'

/** The request starts with the press, and the button turns a moment later. */
const PRESS_BEFORE_TURN_MS = 500

/** Everything that Clerk writes a reason into. */
const PLACE_SELECTOR = '.cl-formField, .cl-otpCodeField, .cl-alert'

/** The requests of the two forms. Others, such as the statistics of Clerk, may fail without harm. */
const FORM_REQUEST = /\/v1\/client\/sign_(?:in|up)s/

/** Which step of the form is on screen. */
const readStep = (root: HTMLElement): string => {
  const title = root.querySelector('.cl-headerTitle')
  // Behind its stand-in the form is there and hidden, and nothing in it can get the focus yet.
  return title?.closest('[style*="display: none"]')
    ? ''
    : (title?.textContent ?? '')
}

/**
 * Finishes what a form from another package leaves open: where the keyboard is, who reports an empty
 * field, and what a person hears when no answer comes.
 *
 * Clerk draws its forms late and again after every answer. Then the focus is on the page and not on the
 * field with the mistake, an empty field gets the bubble of the browser in place of the red text that all
 * other mistakes get, and a lost connection leaves no trace at all. {@link AuthPage} puts the ref around
 * Clerk's form.
 * @param onTrouble - Receives what went wrong after a press, and an element right below the pressed button
 * for the words about it; null at the next press or when the answer comes.
 * @param onHint - Receives the rule that is broken in a field that a person just left, to be read out.
 * @returns A ref for the element around the form.
 * @example
 * const formRef = useFormCare((trouble, place) => setReport({ trouble, place }), setHint)
 * <div ref={formRef}><SignIn /></div>
 */
export function useFormCare(
  onTrouble: (trouble: FormTrouble | null, place: Element | null) => void,
  onHint: (hint: string) => void = () => undefined,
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
    let focusBeforeReason: Element | null = null
    /** The reasons that stood in the form when the button was pressed. Clerk leaves an old one in its place. */
    let reasonsBefore = new WeakMap<Element, string>()
    let hasTypedSince = false
    /** Fields with other words than the ones that the last answer is about. */
    let typedSince = new WeakSet<HTMLInputElement>()
    /** Whether somebody has left the form with a press beside it, so that nothing may call them back. */
    let hasLeft = false
    /** The field that somebody left by a press that has not ended yet. */
    let leftField: HTMLInputElement | null = null
    let leaveTimer: ReturnType<typeof setTimeout> | undefined
    /** Whether the last request got no answer. An old mistake says nothing about it. */
    let isRequestLost = false
    /** Whether the browser has the end of the last request. The button of some steps stops turning before. */
    let isRequestDone = false
    /** Whether the last press got an answer, also one that Clerk has taken away again since. */
    let isAnswered = true
    /** Whether the last answer was about the password. */
    let isPasswordRefused = false
    /** What the server said about a field. Clerk writes "Long enough." over a password that the server refused. */
    const serverReasons = new WeakMap<HTMLInputElement, string>()
    let requestedAt = 0
    let hasAsked = false
    /** What the page says right now, and where. */
    let reported: { trouble: FormTrouble; isGoogle: boolean } | null = null
    let place: Element | null = null
    /** Whether a mouse button or a finger is down. */
    let isPressing = false
    /** Fields that somebody corrects right now. Clerk does not mark one again that it has marked already.
     * It is weak, so that a field that is gone takes what was typed along. */
    const corrected = new WeakSet<HTMLInputElement>()
    /** The reason that stood at a field when somebody began to correct it. */
    const reasonAtEdit = new WeakMap<Element, string>()
    /** The button that turns. It gets the focus back when no answer comes. */
    let pressed: HTMLElement | null = null
    /** A lost request can leave the form locked for good, on the step for a code. */
    const noteLostRequest = (): void => {
      isRequestLost = true
      const button = pressed
      clearTimeout(stuckTimer)
      stuckTimer = setTimeout(() => {
        if (wasLoading) report('stuck', button, isGoogleButton(button))
      }, ANSWER_WITHIN_MS)
    }
    /** Whether this browser tells how a request ended. */
    const knowsRequests =
      typeof PerformanceResourceTiming !== 'undefined' &&
      'responseStatus' in PerformanceResourceTiming.prototype
    const requests =
      typeof PerformanceObserver === 'undefined'
        ? null
        : new PerformanceObserver((list) => {
            for (const entry of list.getEntries())
              // A browser that does not know the status leaves it out, and then only silence tells.
              if (
                entry instanceof PerformanceResourceTiming &&
                FORM_REQUEST.test(entry.name) &&
                // An earlier request says nothing about this one.
                entry.startTime >= requestedAt - PRESS_BEFORE_TURN_MS
              ) {
                isRequestDone = true
                if (entry.responseStatus === 0) noteLostRequest()
              }
          })
    let silenceTimer: ReturnType<typeof setTimeout> | undefined
    let slowTimer: ReturnType<typeof setTimeout> | undefined
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    let stuckTimer: ReturnType<typeof setTimeout> | undefined

    const findFirstWrong = (): HTMLElement | null =>
      root.querySelector<HTMLElement>(
        'input[aria-invalid="true"], [data-hint] input',
      )

    /** Says below a field which rule is broken, or takes that away.
     * @example showHint(field, 'Use at least 8 characters.')
     */
    const showHint = (input: HTMLInputElement, hint: string | null): void => {
      const field = input.closest('.cl-formField')
      if (!field) return
      if (hint === null) {
        if (!field.hasAttribute('data-hint')) return
        field.removeAttribute('data-hint')
        input.setAttribute('aria-invalid', 'false')
        input.setAttribute('aria-description', readNote(input) ?? '')
        return
      }
      if (field.getAttribute('data-hint') === hint) return
      field.setAttribute('data-hint', hint)
      input.setAttribute('aria-invalid', 'true')
      // The sentence is drawn by a style, which not every screen reader reads.
      input.setAttribute('aria-description', hint)
    }

    /** Says what went wrong, right below the pressed button. Clerk's form has no place for words of ours, so
     * it gets an element without a box, which goes again with the words.
     * @example report('google', button, true)
     */
    const report = (
      trouble: FormTrouble,
      button: HTMLElement | null,
      isGoogle: boolean,
    ): void => {
      place?.remove()
      // Clerk may have drawn a new form since the press.
      const group = button?.isConnected
        ? button.closest('.cl-socialButtonsRoot, form')
        : root.querySelector(isGoogle ? '.cl-socialButtonsRoot' : 'form')
      place = group === null ? null : document.createElement('div')
      if (place instanceof HTMLElement) place.style.display = 'contents'
      if (place) group?.append(place)
      reported = { trouble, isGoogle }
      onTrouble(trouble, place)
    }
    const clearReport = (): void => {
      if (reported === null) return
      reported = null
      place?.remove()
      place = null
      onTrouble(null, null)
    }

    /** Reads the reason that holds for a field. Clerk leaves one that is over in the page: it unlinks it from
     * the field first, and half a second later it is invisible.
     * @example readReason(field) // => 'Enter a username.'
     */
    const readReason = (field: Element): string => {
      if (field.matches('.cl-alert')) return field.textContent
      const reason = field.querySelector(ANSWER_SELECTOR)
      if (!reason || getComputedStyle(reason).visibility === 'hidden') return ''
      // Only the fields of the forms have such a link; the one for a code has none.
      if (!field.matches('.cl-formField')) return reason.textContent
      const linked = field
        .querySelector('input')
        ?.getAttribute('aria-describedby')
      return reason.id === '' || linked?.split(' ').includes(reason.id)
        ? reason.textContent
        : ''
    }
    const readReasons = (): Map<Element, string> =>
      new Map(
        [...root.querySelectorAll(PLACE_SELECTOR)].flatMap((field) => {
          const reason = readReason(field)
          return reason ? [[field, reason] as const] : []
        }),
      )

    const hasNewReason = (): boolean =>
      [...readReasons()].some(
        ([field, reason]) => reasonsBefore.get(field) !== reason,
      )

    /** Whether the last press got an answer: a next step, or a reason.
     * @example hasAnswer(false)
     */
    const hasAnswer = (isGoogle: boolean): boolean => {
      if (readStep(root) !== askedStep || hasNewReason()) return true
      if (isRequestLost) return false
      const places = [...readReasons().keys()]
      return isGoogle
        ? places.some((place) => place.matches('.cl-alert'))
        : places.length > 0 || root.querySelector('[data-hint]') !== null
    }

    /** Shows the mistakes of an answer.
     * @example settleAnswer(false)
     */
    const settleAnswer = (isGoogle: boolean): void => {
      // Nobody has checked the corrected words, so the old mistake stays hidden.
      if (isRequestLost && !hasNewReason()) return
      for (const input of root.querySelectorAll('input')) {
        const field = input.closest('.cl-formField')
        // The answer is about other words than the ones that stand there now.
        if (!field || typedSince.has(input)) continue
        field.removeAttribute('data-edited')
        if (corrected.delete(input) && readReason(field) !== '')
          input.setAttribute('aria-invalid', 'true')
        // The button for Google sends nothing of the form.
        if (isGoogle) continue
        if (!isPasswordRefused) serverReasons.delete(input)
        checkField(input)
      }
      markReasons()
      if (!awaitsReason) return
      awaitsReason = false
      if (hasMovedOn(focusBeforeReason)) return
      findFirstWrong()?.focus()
      // A reason for the whole form stands at its top, on a phone above the screen.
      const alert = root.querySelector('.cl-alert')
      if (alert && reasonsBefore.get(alert) !== readReason(alert))
        void alert.scrollIntoView({ block: 'nearest' })
    }

    const isGoogleButton = (button: HTMLElement | null): boolean =>
      Boolean(button?.closest('.cl-socialButtonsRoot, .cl-socialButtons'))

    /** Whether Clerk asks to prove that a person is here. That takes as long as it takes. */
    const asksForProof = (): boolean =>
      (root.querySelector<HTMLElement>('#clerk-captcha')?.offsetHeight ?? 0) > 0

    /** Whether every field is locked. Then the request still runs, although no button turns any more. */
    const isLocked = (): boolean => {
      const fields = [
        ...root.querySelectorAll<HTMLInputElement>(
          'input:not([type="hidden"])',
        ),
      ]
      return fields.length > 0 && fields.every(({ disabled }) => disabled)
    }

    /** Whether somebody has typed since the press, or is in another field than then. Their place is theirs. */
    const hasMovedOn = (focusAtAnswer: Element | null): boolean =>
      hasTypedSince ||
      (document.activeElement !== document.body &&
        document.activeElement !== focusAtAnswer)

    /** Whether a new password is chosen here, which the server can refuse. */
    const isPasswordNew = (): boolean =>
      hasRules() || root.querySelector('.cl-signIn-resetPassword') !== null

    const readNote = (input: HTMLInputElement): string | undefined =>
      hasRules() ? SIGN_UP_NOTES[input.name] : undefined

    /** Only the sign-up form has rules; an old password may be shorter than today's. */
    const hasRules = (): boolean =>
      root.querySelector('.cl-signUp-start, .cl-signUp-root') !== null

    const findRule = (input: HTMLInputElement): string | null =>
      hasRules() || input.name === 'identifier'
        ? checkSignUpField(input.name, input.value)
        : null
    const checkField = (input: HTMLInputElement): void =>
      showHint(input, findRule(input) ?? serverReasons.get(input) ?? null)

    /** Gives the focus a place when a redraw has thrown it out. */
    const placeFocus = (isNewStep: boolean): void => {
      if (document.activeElement !== document.body) return
      if (hasLeft && !isNewStep) return
      const wrong = findFirstWrong()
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

    /** Begins to watch a press: everything that is said from here on belongs to it.
     * @example startAsking(button)
     */
    const startAsking = (button: HTMLElement | null): void => {
      pressed = button
      askedStep = readStep(root)
      reasonsBefore = new WeakMap(readReasons())
      isRequestLost = false
      isAnswered = false
      isPasswordRefused = false
      isRequestDone = false
      requestedAt = performance.now()
      hasAsked = true
      hasTypedSince = false
      typedSince = new WeakSet()
      hasLeft = false
      awaitsReason = false
      clearTimeout(silenceTimer)
      clearTimeout(settleTimer)
      clearReport()
    }

    /** Shows the answer to the last press, and says so when none comes. */
    const awaitAnswer = (): void => {
      const button = pressed
      const isGoogle = isGoogleButton(button)
      const focusAtAnswer = document.activeElement
      awaitsReason = !isGoogle
      focusBeforeReason = focusAtAnswer
      clearTimeout(silenceTimer)
      clearTimeout(settleTimer)
      // Until then the old mistake is still in the page, hidden because its field has been corrected.
      settleTimer = setTimeout(() => settleAnswer(isGoogle), ANSWER_SETTLES_MS)
      const endSilence = (): void => {
        awaitsReason = false
        if (isAnswered || hasAnswer(isGoogle)) return
        const isUnderWay = knowsRequests && !isRequestDone
        if (isUnderWay && performance.now() - requestedAt < SLOW_AFTER_MS) {
          silenceTimer = setTimeout(endSilence, ANSWER_WITHIN_MS)
          return
        }
        if (isUnderWay) {
          report('slow', button, isGoogle)
          return
        }
        report(isGoogle ? 'google' : 'form', button, isGoogle)
        if (!hasMovedOn(focusAtAnswer)) button?.focus()
      }
      silenceTimer = setTimeout(endSilence, ANSWER_WITHIN_MS)
    }

    /** Follows the button that turns. Some steps turn so shortly that nobody sees it; see markPressed. */
    const watchAnswer = (): void => {
      const turning = root.querySelector('.cl-loading')
      const isLoading = turning !== null || (wasLoading && isLocked())
      if (isLoading && !wasLoading) {
        const button =
          turning?.closest('button') ?? turning?.querySelector('button') ?? null
        // The press on a button of a form has begun this already.
        const isKnown =
          pressed !== null &&
          pressed === button &&
          performance.now() - requestedAt < PRESS_BEFORE_TURN_MS
        if (!isKnown) startAsking(button)
        clearTimeout(silenceTimer)
        clearTimeout(settleTimer)
        slowTimer = setTimeout(() => {
          if (!asksForProof() && !isRequestLost)
            report('slow', button, isGoogleButton(button))
        }, SLOW_AFTER_MS)
      }
      if (!isLoading && wasLoading) {
        clearTimeout(slowTimer)
        clearTimeout(stuckTimer)
        clearReport()
        awaitAnswer()
      }
      wasLoading = isLoading
      // An old reason that still stands there counts only if it stays; see the timer above.
      if (!isLoading && (readStep(root) !== askedStep || hasNewReason()))
        isAnswered = true
      if (reported === null) return
      const { trouble, isGoogle } = reported
      // An answer can come after all.
      if (!isLoading && hasAnswer(isGoogle)) clearReport()
      else if (place?.isConnected === false) report(trouble, null, isGoogle)
    }

    /** Keeps what the server says about a password. Clerk shows it for less than half a second. */
    const keepPasswordReason = (): void => {
      const input = root.querySelector<HTMLInputElement>(
        '.cl-formField input[name="password"]',
      )
      const field = input?.closest('.cl-formField')
      if (!input || !field || !isPasswordNew() || wasLoading) return
      const reason = readReason(field)
      if (reason === '' || typedSince.has(input) || !hasAsked) return
      isPasswordRefused = true
      serverReasons.set(input, reason)
      showHint(input, reason)
    }

    /** Marks the fields with a reason, which takes the place of the note below them. */
    const markReasons = (): void => {
      for (const field of root.querySelectorAll('[data-note]'))
        field.toggleAttribute(
          'data-wrong',
          !field.matches('[data-edited], [data-untouched]') &&
            readReason(field) !== '',
        )
    }

    /** Shows a reason that Clerk gives while somebody types, such as two passwords that differ. The sign-up form
     * has our own rules for that. */
    const showNewReasons = (): void => {
      if (hasRules()) return
      for (const field of root.querySelectorAll('[data-edited]')) {
        const reason = readReason(field)
        if (reason !== '' && reason !== reasonAtEdit.get(field))
          field.removeAttribute('data-edited')
      }
    }

    const care = (): void => {
      // Going through an empty field is no mistake, so nothing is red before the first press. A field that
      // comes with a mistake was sent before.
      for (const field of root.querySelectorAll(
        '.cl-formField:not([data-cared])',
      )) {
        field.setAttribute('data-cared', '')
        const input = field.querySelector('input')
        const note = input ? readNote(input) : undefined
        if (note) {
          field.setAttribute('data-note', note)
          input?.setAttribute('aria-description', note)
        }
        if (!field.querySelector(ANSWER_SELECTOR))
          field.setAttribute('data-untouched', '')
      }
      for (const form of root.querySelectorAll('form')) form.noValidate = true
      // Clerk calls a refused password fine again as soon as it is long enough.
      for (const input of root.querySelectorAll(
        '[data-hint] input[aria-invalid="false"]',
      ))
        input.setAttribute('aria-invalid', 'true')
      // It also links its praise to the field, and a screen reader would read that in place of the reason.
      for (const input of root.querySelectorAll(
        '[data-hint] input[aria-describedby]',
      )) {
        const linked = root.querySelector(
          `[id="${input.getAttribute('aria-describedby')}"]`,
        )
        if (!linked?.matches('.cl-formFieldErrorText'))
          input.removeAttribute('aria-describedby')
      }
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
        // The keyboard of a phone then has an @.
        if (field.getAttribute('name') === 'identifier')
          field.setAttribute('inputmode', 'email')
      }
      root
        .querySelector('.cl-identityPreviewEditButton')
        ?.setAttribute('aria-label', 'Change the address')
      if (nextStep !== '') step = nextStep
      placeFocus(isNewStep)
      watchAnswer()
      keepPasswordReason()
      showNewReasons()
      markReasons()
    }

    const markEdited = ({ target }: Event): void => {
      if (!(target instanceof HTMLInputElement)) return
      hasTypedSince = true
      typedSince.add(target)
      // The same rule broken again is read out again only when the words were gone in between.
      onHint('')
      const field = target.closest('.cl-formField')
      if (field && !field.hasAttribute('data-edited')) {
        reasonAtEdit.set(field, readReason(field))
        field.setAttribute('data-edited', '')
      }
      const wasWrong = target.getAttribute('aria-invalid') === 'true'
      serverReasons.delete(target)
      showHint(target, null)
      markReasons()
      if (!wasWrong) return
      // The red text is hidden from here on, so a screen reader must not call the field wrong either.
      target.setAttribute('aria-invalid', 'false')
      corrected.add(target)
    }

    /** Finds the button that a press on Enter stands for.
     * @example findSubmit(event.target)
     */
    const findSubmit = (form: EventTarget | null): HTMLElement | null =>
      form instanceof Element
        ? form.querySelector<HTMLElement>(
            '.cl-formButtonPrimary, [type="submit"]',
          )
        : null

    /** From the first press on, a mistake is a mistake in every field. */
    const markPressed = (event: Event): void => {
      for (const field of root.querySelectorAll('[data-untouched]'))
        field.removeAttribute('data-untouched')
      const form = event.target
      // Only a field of this form that can be corrected may stop it.
      const address =
        form instanceof HTMLFormElement
          ? form.querySelector<HTMLInputElement>(
              'input[name="emailAddress"], input[name="identifier"]',
            )
          : null
      if (!address || address.disabled || findRule(address) === null) {
        startAsking(
          (event instanceof SubmitEvent ? event.submitter : null) ??
            findSubmit(form),
        )
        awaitAnswer()
        return
      }
      // No server can make an address out of this, so nothing leaves the browser.
      event.preventDefault()
      event.stopPropagation()
      clearReport()
      for (const input of root.querySelectorAll('input')) checkField(input)
      onHint(findRule(address) ?? '')
      findFirstWrong()?.focus()
    }

    const checkLeft = (input: HTMLInputElement): void => {
      checkField(input)
      onHint(findRule(input) ?? '')
    }

    /** Checks a field that somebody leaves. The sentence moves what stands below, so a press on a link there
     * has to end first. */
    const noteLeave = ({ target }: Event): void => {
      // A redraw that takes a field away or locks it is not a person who leaves.
      hasLeft =
        target instanceof HTMLElement &&
        target.isConnected &&
        !target.matches(':disabled')
      if (!(target instanceof HTMLInputElement)) return
      if (isPressing) leftField = target
      else checkLeft(target)
    }
    const noteArrival = (): void => {
      hasLeft = false
    }
    const notePress = ({ type }: Event): void => {
      isPressing = type === 'pointerdown'
      if (isPressing || leftField === null) return
      const field = leftField
      leftField = null
      leaveTimer = setTimeout(() => checkLeft(field))
    }

    const observer = new MutationObserver(care)
    observer.observe(root, {
      attributeFilter: [
        'aria-describedby',
        'aria-invalid',
        'class',
        'disabled',
      ],
      characterData: true,
      childList: true,
      subtree: true,
    })
    requests?.observe({ type: 'resource' })
    root.addEventListener('input', markEdited)
    root.addEventListener('focusout', noteLeave)
    root.addEventListener('focusin', noteArrival)
    // Clerk can stop the event, so it is heard on its way down.
    root.addEventListener('submit', markPressed, true)
    window.addEventListener('pointerdown', notePress, true)
    window.addEventListener('pointerup', notePress)
    window.addEventListener('pointercancel', notePress)
    care()
    return (): void => {
      clearTimeout(silenceTimer)
      clearTimeout(slowTimer)
      clearTimeout(stuckTimer)
      clearTimeout(settleTimer)
      clearTimeout(leaveTimer)
      place?.remove()
      observer.disconnect()
      requests?.disconnect()
      root.removeEventListener('input', markEdited)
      root.removeEventListener('focusout', noteLeave)
      root.removeEventListener('focusin', noteArrival)
      root.removeEventListener('submit', markPressed, true)
      window.removeEventListener('pointerdown', notePress, true)
      window.removeEventListener('pointerup', notePress)
      window.removeEventListener('pointercancel', notePress)
    }
  })

  return ref
}
