import { useRef, type RefObject } from 'react'

import {
  checkSignUpField,
  SIGN_UP_NOTES,
} from '@/components/auth/checkSignUpField'

import {
  createPressWatch,
  type FormTrouble,
  type Press,
  type PressHost,
  type PressKind,
} from './createPressWatch'
import { useInitialEffect } from './use-initial-effect'

export type { FormTrouble } from './createPressWatch'

/** What Clerk writes when it has an answer that is no next step. */
const ANSWER_SELECTOR =
  '.cl-formFieldErrorText, .cl-formFieldError, .cl-alert, .cl-otpCodeFieldErrorText'

/** Clerk checks the length of a new password once more while its request runs, and that can wipe out the reason
 * of the server before anybody sees it. Every other field keeps its reason, so only the password is left. */
const PASSWORD_REFUSED =
  'This password was not accepted. It may be in a public list of stolen passwords. Choose another one.'
/** The same for Safari, which does not tell whether the server said no. */
const PASSWORD_LIKELY_REFUSED =
  'That did not work. The password may be in a public list of stolen passwords. Choose another one.'

/** Everything that Clerk writes a reason into. */
const PLACE_SELECTOR = '.cl-formField, .cl-otpCodeField, .cl-alert'

/** Something in an element that Clerk does not show. Our own styles hide a mistake in another way. */
const HIDDEN_SELECTOR = '[hidden], [style*="display: none"]'

/** Which step of the form is on screen. */
const readStep = (root: HTMLElement): string => {
  const title = root.querySelector('.cl-headerTitle')
  // Behind its stand-in the form is there and hidden, and nothing in it can get the focus yet.
  return title?.closest(HIDDEN_SELECTOR) ? '' : (title?.textContent ?? '')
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
    /** Whether somebody has left the form with a press beside it, so that nothing may call them back. */
    let hasLeft = false
    /** The field that somebody left by a press that has not ended yet. */
    let leftField: HTMLInputElement | null = null
    let leaveTimer: ReturnType<typeof setTimeout> | undefined
    /** What the server said about a field. Clerk writes "Long enough." over a password that the server refused. */
    const serverReasons = new WeakMap<HTMLInputElement, string>()
    /** What the page says right now, and where. */
    let reported: { trouble: FormTrouble; press: Press } | null = null
    let place: Element | null = null
    /** Whether a mouse button or a finger is down. */
    let isPressing = false
    /** Fields that somebody corrects right now. Clerk does not mark one again that it has marked already.
     * It is weak, so that a field that is gone takes what was typed along. */
    const corrected = new WeakSet<HTMLInputElement>()
    /** The ids of reasons that are hidden while somebody corrects their field; see {@link hideFromReaders}. */
    const ownIds = new WeakMap<Element, string>()
    /** The reason that stood at a field when somebody began to correct it. */
    const reasonAtEdit = new WeakMap<Element, string>()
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
     * @example report('google', press)
     */
    const report = (trouble: FormTrouble, press: Press): void => {
      // Outside of the page every new place would count as lost, and the next change would make another one.
      if (!root.isConnected) return
      if (reported?.trouble === trouble && place?.isConnected) return
      place?.remove()
      // Clerk may have drawn a new form since the press.
      const group = press.button?.isConnected
        ? press.button.closest('.cl-socialButtonsRoot, form')
        : root.querySelector(
            press.kind === 'google' ? '.cl-socialButtonsRoot' : 'form',
          )
      place = group === null ? null : document.createElement('div')
      if (place instanceof HTMLElement) place.style.display = 'contents'
      if (place) group?.append(place)
      reported = { trouble, press }
      onTrouble(trouble, place)
      if (trouble !== 'slow' && !hasMovedOn(press)) press.button?.focus()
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
      // Clerk writes into two places by turns, and the old one stays in the page.
      const places = field.matches('.cl-alert')
        ? [field]
        : [...field.querySelectorAll(ANSWER_SELECTOR)]
      // Only the fields of the forms have a link to their reason; the one for a code has none.
      const linked = field.matches('.cl-formField')
        ? (field
            .querySelector('input')
            ?.getAttribute('aria-describedby')
            ?.split(' ') ?? [])
        : null
      const reason = places.find(
        (place) =>
          !place.closest(HIDDEN_SELECTOR) &&
          getComputedStyle(place).visibility !== 'hidden' &&
          (linked === null ||
            place.id === '' ||
            linked.includes(ownIds.get(place) ?? place.id)),
      )
      return reason?.textContent ?? ''
    }
    const readReasons = (): Map<Element, string> =>
      new Map(
        [...root.querySelectorAll(PLACE_SELECTOR)].flatMap((field) => {
          const reason = readReason(field)
          return reason ? [[field, reason] as const] : []
        }),
      )

    /** Whether a reason stands there; see {@link PressHost}.
     * @example hasReason('form') // => true below "Too many tries."
     */
    const hasReason: PressHost['hasReason'] = (which) => {
      const places = [...readReasons().keys()]
      if (which === 'form')
        return places.some((place) => place.matches('.cl-alert'))
      const isHintShown = root.querySelector('[data-hint]') !== null
      return (
        isHintShown ||
        places.some(
          (place) =>
            which === 'any' || !place.matches('[data-edited], .cl-alert'),
        )
      )
    }

    /** Takes the reasons of a field away from screen readers, which would go on reading them. The link of the field
     * belongs to Clerk, so the reason gets another id, and the link leads nowhere for a while.
     * @example hideFromReaders(field)
     */
    const hideFromReaders = (field: Element): void => {
      for (const reason of field.querySelectorAll(ANSWER_SELECTOR)) {
        if (reason.id === '' || ownIds.has(reason)) continue
        ownIds.set(reason, reason.id)
        reason.id += '-corrected'
      }
    }
    /** Gives the reasons of a field their own ids back.
     * @example showToReaders(field)
     */
    const showToReaders = (field: Element): void => {
      for (const reason of field.querySelectorAll(ANSWER_SELECTOR)) {
        const id = ownIds.get(reason)
        // Clerk can have given the id to a new reason meanwhile.
        if (id !== undefined && !root.querySelector(`[id="${id}"]`))
          reason.id = id
        ownIds.delete(reason)
      }
    }

    /** Shows the mistakes of an answer.
     * @example settleAnswer(press)
     */
    const settleAnswer = (press: Press): void => {
      // Nobody has checked the corrected words, so the old mistake stays hidden.
      const isUnread = press.outcome === 'lost' || press.outcome === 'failed'
      if (isUnread && press.reasonAt === null) return
      // The other buttons send nothing of the form.
      if (press.kind !== 'form') return
      for (const input of root.querySelectorAll('input')) {
        const field = input.closest('.cl-formField')
        // The answer is about other words than the ones that stand there now.
        if (!field || press.typed.has(input)) continue
        field.removeAttribute('data-edited')
        showToReaders(field)
        if (corrected.delete(input) && readReason(field) !== '')
          input.setAttribute('aria-invalid', 'true')
        if (!press.isPasswordRefused) serverReasons.delete(input)
        checkField(input)
      }
      markReasons()
      if (hasMovedOn(press)) return
      findFirstWrong()?.focus()
      // A reason for the whole form stands at its top, on a phone above the screen.
      const alert = root.querySelector('.cl-alert')
      if (alert && press.reasons.get(alert) !== readReason(alert))
        void alert.scrollIntoView({ block: 'nearest' })
    }

    const readKind = (button: HTMLElement | null): PressKind => {
      if (button?.closest('.cl-socialButtonsRoot, .cl-socialButtons'))
        return 'google'
      return button?.matches('.cl-formResendCodeLink') ? 'code' : 'form'
    }

    /** Whether Clerk checks that a person is here: in the form, or in a window of its own beside it. */
    const readProof = (): 'none' | 'runs' | 'asks' => {
      const inForm = root.querySelector<HTMLElement>('#clerk-captcha')
      if ((inForm?.offsetHeight ?? 0) > 0) return 'asks'
      const inWindow = document.querySelector('#cl-modal-captcha-wrapper')
      if (!inWindow) return 'none'
      return getComputedStyle(inWindow).visibility === 'hidden'
        ? 'runs'
        : 'asks'
    }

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
    const hasMovedOn = (press: Press): boolean => {
      const { activeElement } = document
      if (press.hasTyped) return true
      // A press beside the form puts the focus on the page. A locked field does that too, but nobody left it.
      if (hasLeft && activeElement === document.body) return true
      if (
        activeElement === document.body ||
        activeElement === press.focusAtPress
      )
        return false
      return (
        !root.contains(activeElement) || activeElement !== press.focusAtStop
      )
    }

    /** Whether a new password is chosen here, which the server can refuse. */
    const isPasswordNew = (): boolean =>
      hasRules() || root.querySelector('input[name="confirmPassword"]') !== null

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

    const watch = createPressWatch({
      readStep: () => readStep(root),
      readReasons,
      readKind,
      hasReason,
      readProof,
      findNewPassword: () => {
        const input = root.querySelector<HTMLInputElement>(
          'input[name="password"]',
        )
        return input?.value && isPasswordNew() ? input : null
      },
      settle: settleAnswer,
      refusePassword: (press, password) => {
        serverReasons.set(
          password,
          press.outcome === 'refused'
            ? PASSWORD_REFUSED
            : PASSWORD_LIKELY_REFUSED,
        )
        checkField(password)
        if (!hasMovedOn(press)) password.focus()
      },
      report,
      clearReport,
    })

    /** Tells the watch which button turns. A form that is locked waits too, although no button turns any more. */
    const followButton = (): void => {
      const turning = root.querySelector('.cl-loading')
      const before = watch.current()
      const wasTurning = before?.stoppedAt === null
      watch.follow(
        turning !== null || (wasTurning && isLocked()),
        turning?.closest('button') ?? turning?.querySelector('button') ?? null,
      )
      // Safari gives a pressed button no focus, so the press looks as if somebody had left the form.
      if (watch.current() !== before) hasLeft = false
      // Clerk has drawn a new form around the words.
      if (reported && place?.isConnected === false)
        report(reported.trouble, reported.press)
    }

    /** Keeps what the server says about a password. Clerk shows it for less than half a second. */
    const keepPasswordReason = (): void => {
      const input = root.querySelector<HTMLInputElement>(
        '.cl-formField input[name="password"]',
      )
      const field = input?.closest('.cl-formField')
      const press = watch.current()
      if (!input || !field || !press || !isPasswordNew()) return
      const reason = readReason(field)
      if (reason === '' || press.typed.has(input)) return
      // The old reason is about the old password, until the server has refused this one too.
      if (press.reasons.get(field) === reason && press.outcome !== 'refused')
        return
      press.isPasswordRefused = true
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
        if (reason === '' || reason === reasonAtEdit.get(field)) continue
        field.removeAttribute('data-edited')
        showToReaders(field)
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
        const ids = input.getAttribute('aria-describedby')?.split(' ') ?? []
        const isReasonLinked = [
          ...root.querySelectorAll('.cl-formFieldErrorText'),
        ].some((reason) => ids.includes(ownIds.get(reason) ?? reason.id))
        if (!isReasonLinked) input.removeAttribute('aria-describedby')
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
      // Clerk asks for the first code by itself. When that gets lost, nobody would hear of it.
      const newCode = root.querySelector<HTMLElement>('.cl-formResendCodeLink')
      if (isNewStep && newCode)
        watch.begin(newCode, { isExact: true, isUnasked: true })
      placeFocus(isNewStep)
      followButton()
      keepPasswordReason()
      showNewReasons()
      markReasons()
    }

    const markEdited = ({ target }: Event): void => {
      if (!(target instanceof HTMLInputElement)) return
      const press = watch.current()
      press?.typed.add(target)
      if (press) press.hasTyped = true
      // The same rule broken again is read out again only when the words were gone in between.
      onHint('')
      const field = target.closest('.cl-formField')
      if (field && !field.hasAttribute('data-edited')) {
        reasonAtEdit.set(field, readReason(field))
        field.setAttribute('data-edited', '')
        hideFromReaders(field)
      }
      const wasWrong = target.getAttribute('aria-invalid') === 'true'
      serverReasons.delete(target)
      showHint(target, null)
      // What was missing in the second field can be right again with other words in the first.
      const second = root.querySelector<HTMLInputElement>(
        'input[name="confirmPassword"]',
      )
      if (second && target.name === 'password') {
        serverReasons.delete(second)
        showHint(second, null)
      }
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

    /** Finds what is missing on the step for a new password. Clerk sends nothing then and says nothing.
     * @example findMissing(event.target)
     */
    const findMissing = (
      form: EventTarget | null,
    ): { input: HTMLInputElement; words: string } | null => {
      if (!(form instanceof HTMLFormElement)) return null
      const second = form.querySelector<HTMLInputElement>(
        'input[name="confirmPassword"]',
      )
      const first = form.querySelector<HTMLInputElement>(
        'input[name="password"]',
      )
      if (!first || !second || (first.value && first.value === second.value))
        return null
      return first.value
        ? { input: second, words: 'Type the same password here.' }
        : { input: first, words: 'Type a new password here.' }
    }

    /** From the first press on, a mistake is a mistake in every field. */
    const markPressed = (event: Event): void => {
      for (const field of root.querySelectorAll('[data-untouched]'))
        field.removeAttribute('data-untouched')
      const form = event.target
      // Only a field that can be corrected may stop the form.
      const address =
        form instanceof HTMLFormElement
          ? [
              ...form.querySelectorAll<HTMLInputElement>(
                'input[name="emailAddress"], input[name="identifier"]',
              ),
            ].find(
              (input) =>
                input.type !== 'hidden' &&
                !input.closest(HIDDEN_SELECTOR) &&
                !input.readOnly &&
                !input.matches(':disabled') &&
                findRule(input) !== null,
            )
          : undefined
      const missing = findMissing(form)
      if (missing) {
        event.preventDefault()
        event.stopPropagation()
        watch.forget()
        missing.input.focus()
        // It stays until somebody types, also when they only leave the field.
        serverReasons.set(missing.input, missing.words)
        checkField(missing.input)
        onHint(missing.words)
        return
      }
      if (!address) {
        hasLeft = false
        watch.begin(
          (event instanceof SubmitEvent ? event.submitter : null) ??
            findSubmit(form),
          { isExact: true },
        )
        return
      }
      // No server can make an address out of this, so nothing leaves the browser.
      event.preventDefault()
      event.stopPropagation()
      watch.forget()
      for (const input of root.querySelectorAll('input')) checkField(input)
      onHint(findRule(address) ?? '')
      findFirstWrong()?.focus()
    }

    /** "Send a new one" sends no form, so its press is heard here. */
    const noteNewCode = ({ target }: Event): void => {
      const button =
        target instanceof Element
          ? target.closest<HTMLElement>('.cl-formResendCodeLink')
          : null
      if (button && !button.matches(':disabled'))
        watch.begin(button, { isExact: true })
    }

    /** Enter in the boxes for the code asks for the same as the button. Clerk itself hears it only there. */
    const pressForCode = (event: KeyboardEvent): void => {
      const { key, target, isComposing, repeat } = event
      if (key !== 'Enter' || isComposing || !(target instanceof Element)) return
      if (!target.closest('.cl-otpCodeField') || target.closest('form')) return
      event.preventDefault()
      // Somebody who holds the key asks once.
      if (!repeat)
        root.querySelector<HTMLElement>('.cl-formButtonPrimary')?.click()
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
      clearTimeout(leaveTimer)
      leaveTimer = setTimeout(() => checkLeft(field))
    }

    /** A browser can keep the page as it was, with the words about a slow Google, and show it again on the way back. */
    const noteReturn = ({ persisted }: PageTransitionEvent): void => {
      if (persisted) watch.forget()
    }

    const observer = new MutationObserver(care)
    observer.observe(root, {
      attributeFilter: [
        'aria-describedby',
        'aria-invalid',
        'class',
        'disabled',
        // The stand-in goes with a style of the element around the form.
        'style',
      ],
      characterData: true,
      childList: true,
      subtree: true,
    })
    root.addEventListener('input', markEdited)
    root.addEventListener('focusout', noteLeave)
    root.addEventListener('keydown', pressForCode)
    root.addEventListener('focusin', noteArrival)
    // Clerk can stop the event, so it is heard on its way down.
    root.addEventListener('submit', markPressed, true)
    root.addEventListener('click', noteNewCode, true)
    window.addEventListener('pageshow', noteReturn)
    window.addEventListener('pointerdown', notePress, true)
    window.addEventListener('pointerup', notePress)
    window.addEventListener('pointercancel', notePress)
    care()
    return (): void => {
      watch.stop()
      clearTimeout(leaveTimer)
      place?.remove()
      observer.disconnect()
      root.removeEventListener('input', markEdited)
      root.removeEventListener('focusout', noteLeave)
      root.removeEventListener('keydown', pressForCode)
      root.removeEventListener('focusin', noteArrival)
      root.removeEventListener('submit', markPressed, true)
      root.removeEventListener('click', noteNewCode, true)
      window.removeEventListener('pageshow', noteReturn)
      window.removeEventListener('pointerdown', notePress, true)
      window.removeEventListener('pointerup', notePress)
      window.removeEventListener('pointercancel', notePress)
    }
  })

  return ref
}
