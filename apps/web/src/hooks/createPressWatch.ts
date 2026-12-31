import { match, P } from 'ts-pattern'

/** After a button is ready again, a next step or a reason shows up well within this time. */
const ANSWER_WITHIN_MS = 1_200
/** After this time a person wonders whether anything happens. Clerk keeps every field locked meanwhile. */
const SLOW_AFTER_MS = 5_000
/** Safari does not tell a yes from a no, and after a yes the next step can need a little longer. */
const YES_MOVES_ON_WITHIN_MS = 2_500
/** Clerk draws a mistake 100 ms after its answer. After this pause all of them are there. */
const ANSWER_SETTLES_MS = 180
/** A button that turned longer than this has waited for its request. */
const TURN_MEANS_REQUEST_MS = 100
/** A request starts with the press, and the button turns a moment later. */
const PRESS_BEFORE_TURN_MS = 500

/** Clerk asks for a code while it draws the step for it. */
const STEP_BEFORE_REQUEST_MS = 50

/** The requests of the two forms. Others, such as the statistics of Clerk, may fail without harm. */
const FORM_REQUEST = /\/v1\/client\/sign_(?:in|up)s/

/**
 * What a person has to hear about a press on a button of the form.
 * - `slow`: the answer takes long
 * - `google`: the button for Google got no answer
 * - `form`: the button of the form got none
 * - `stuck`: the request is lost, and the form stays locked
 * - `refused`: the server answered with an error, and Clerk shows no reason
 * - `code`: no new code was sent
 */
export type FormTrouble =
  'slow' | 'google' | 'form' | 'stuck' | 'refused' | 'code'

/** What a press asks for: the form itself, the way to Google, or a new code. Only the form sends its fields. */
export type PressKind = 'form' | 'google' | 'code'

/** One press on a button of the form, and everything that is known about it. A new press gets a new one. */
export interface Press {
  button: HTMLElement | null
  kind: PressKind
  /** Whether Clerk asks for a code by itself, as it does when its step opens. It does not always, so only a
   * loss is worth a word. */
  isUnasked: boolean
  /** Whether the press itself was seen. Otherwise only the turning button told of it, a moment later. */
  isExact: boolean
  at: number
  /** When the waiting began that a person can call slow. A proof that somebody gives does not count. */
  waitsSince: number
  /** The step and the reasons that stood there before. Clerk leaves an old reason in its place. */
  step: string
  reasons: Map<Element, string>
  /** How its request ended, as far as the browser tells. `refused` is about what was typed, `failed` is not.
   * Safari knows only `answered`, and says nothing at all about a lost one. */
  outcome: 'open' | 'lost' | 'refused' | 'failed' | 'accepted' | 'answered'
  doneAt: number | null
  /** Start of the request that the outcome is about; a press can send two. */
  requestAt: number
  hasNextStep: boolean
  /** When a new reason was seen first. Clerk can take it away again. */
  reasonAt: number | null
  /** When its button began to turn. Some steps turn so shortly that it says nothing about the request. */
  turnedAt: number | null
  /** When its button stopped turning; null while it turns. */
  stoppedAt: number | null
  focusAtPress: Element | null
  focusAtStop: Element | null
  isSettled: boolean
  /** Whether our own words about it stand there. What they say can be over with the answer. */
  hasWords: boolean
  /** Whether everything has been said about it. */
  isOver: boolean
  /** Whether the server has given a reason for the password. */
  isPasswordRefused: boolean
  /** Fields that got other words since. The answer is not about those. */
  typed: WeakSet<HTMLInputElement>
  hasTyped: boolean
}

/** What the watch asks of the form around it. {@link useFormCare} answers. */
export interface PressHost {
  readStep: () => string
  readReasons: () => Map<Element, string>
  readKind: (button: HTMLElement | null) => PressKind
  /** Whether a reason stands there right now, also an old one: `any`, one that is `shown` at a field, or one
   * for the whole `form`. One below corrected words is hidden, and one for the form can be from the press before. */
  hasReason: (which: 'any' | 'shown' | 'form') => boolean
  /** Whether Clerk checks in its own window that a person is here, and whether it asks something for that. */
  readProof: () => 'none' | 'runs' | 'asks'
  /** The field with a new password, when the server can refuse one here. */
  findNewPassword: () => HTMLInputElement | null
  /** Shows the mistakes of the answer. */
  settle: (press: Press) => void
  refusePassword: (press: Press, password: HTMLInputElement) => void
  report: (trouble: FormTrouble, press: Press) => void
  clearReport: () => void
}

/** The end of the watch, one press at a time. */
interface PressWatch {
  current: () => Press | null
  begin: (
    button: HTMLElement | null,
    options: { isExact: boolean; isUnasked?: boolean },
  ) => void
  /** Follows the button that turns, or tells that none does. */
  follow: (isTurning: boolean, button: HTMLElement | null) => void
  /** Forgets the press, for one that never left the browser. */
  forget: () => void
  stop: () => void
}

/**
 * Finds out what became of a press on a button of Clerk's form, and says so when Clerk does not.
 *
 * Clerk is silent about a lost connection, and it can wipe out a reason before anybody sees it. So the watch
 * puts together what the page shows, how long the button turns, and how the browser saw the request end.
 * There is one record for each press and one place that decides, {@link judge}, which runs after every change
 * and at the next moment that matters. {@link useFormCare} makes one watch for each form.
 * @param host - Reads the form and says what the watch has found.
 * @example
 * const watch = createPressWatch(host)
 * watch.begin(button, { isExact: true })
 */
export function createPressWatch(host: PressHost): PressWatch {
  let press: Press | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Whether this browser tells how a request ended. Safari does not. */
  const knowsStatus =
    typeof PerformanceResourceTiming !== 'undefined' &&
    'responseStatus' in PerformanceResourceTiming.prototype
  /** Whether it tells at least that a request was answered. Safari does, and is silent about a lost one. */
  const knowsAnswers = typeof PerformanceResourceTiming !== 'undefined'

  const say = (trouble: FormTrouble, current: Press): void => {
    // A slow or stuck press can still end in another way, and so can a code that is on its way.
    current.isOver = !(
      trouble === 'slow' ||
      trouble === 'stuck' ||
      (trouble === 'code' && current.outcome === 'open')
    )
    current.hasWords = true
    host.report(trouble, current)
  }
  /** Ends a press that needs no words of ours. */
  const endQuietly = (current: Press): number => {
    current.isOver = true
    host.clearReport()
    return Infinity
  }
  const settle = (current: Press): void => {
    if (current.isSettled) return
    current.isSettled = true
    host.settle(current)
  }
  const hasNewReason = (current: Press): boolean =>
    [...host.readReasons()].some(
      ([place, reason]) => current.reasons.get(place) !== reason,
    )

  /** Says that it takes long when its time has come, or returns when to look again. */
  const waitForSlow = (current: Press, now: number): number => {
    const slowAt =
      Math.max(current.waitsSince, current.doneAt ?? 0) + SLOW_AFTER_MS
    if (now < slowAt) return slowAt
    say('slow', current)
    return Infinity
  }

  /** Whether the button turned until its request ended. Safari says nothing about a lost one, only this does.
   * After a press on a form some steps turn for a moment only, long before the request ends. */
  const hasTurnedToTheEnd = ({
    isExact,
    turnedAt,
    stoppedAt,
  }: Press): boolean =>
    turnedAt !== null &&
    stoppedAt !== null &&
    (!isExact || stoppedAt - turnedAt >= TURN_MEANS_REQUEST_MS)

  /** Whether the page shows what became of the press.
   * A reason that Clerk has wiped out again answers nobody, unless this browser knows no more than that. */
  const isAnswerShown = (current: Press): boolean =>
    current.hasNextStep ||
    (current.reasonAt !== null &&
      (hasNewReason(current) || current.outcome === 'open'))

  /** Lets the answer speak, and ends the press as soon as a reason has stood there long enough to be seen.
   * Who corrects the words then takes the reason away, and that is no new silence. */
  const letAnswerSpeak = (current: Press, now: number): number => {
    host.clearReport()
    if (current.reasonAt === null) return Infinity
    const isReadAt = current.reasonAt + ANSWER_SETTLES_MS
    if (now < isReadAt) return isReadAt
    if (current.stoppedAt !== null) current.isOver = true
    return Infinity
  }

  /** Waits for a proof, which takes as long as it takes. The request that brought it up is sent once more after it.
   * @returns Whether somebody is asked for something right now.
   */
  const isProofAsked = (current: Press, now: number): boolean => {
    const proof = host.readProof()
    if (proof === 'none') return false
    // Only a change may clear the words. Cleared and written in turns, they would wake the watch without an end.
    if (current.outcome !== 'open') {
      current.outcome = 'open'
      current.doneAt = null
      current.isOver = false
      host.clearReport()
    }
    if (proof === 'runs') return false
    host.clearReport()
    current.waitsSince = now
    return true
  }

  /** Whether nobody can say yet that the request has ended. */
  const isUnderWay = (current: Press): boolean =>
    current.outcome === 'open' &&
    (current.stoppedAt === null ||
      (navigator.onLine && (knowsStatus || !hasTurnedToTheEnd(current))))

  /** Speaks up when a request takes long. */
  const decideUnderWay = (current: Press, now: number): number => {
    const slowAt = current.waitsSince + SLOW_AFTER_MS
    if (now < slowAt) return slowAt
    const isTurning = current.stoppedAt === null
    // Clerk can answer without a request, and then the reason at the field is the answer.
    if (!isTurning && current.kind === 'form' && host.hasReason('shown'))
      return endQuietly(current)
    // Without a request in sight nobody can say whether it is slow or lost, and then a new press helps more.
    say(
      match({ kind: current.kind, isLikelyLost: !knowsStatus && !isTurning })
        .with({ kind: 'code' }, () => 'code' as const)
        .with({ isLikelyLost: true }, ({ kind }) => kind)
        .otherwise(() => 'slow' as const),
      current,
    )
    return Infinity
  }

  /** Whether an old reason is the answer to this press as well. After a lost request nobody has looked at the
   * new words, and a server that failed has not either. */
  const isAnsweredByOldReason = ({ kind, outcome }: Press): boolean => {
    const which = kind === 'form' ? 'any' : 'form'
    return match(outcome)
      .with('lost', () => false)
      .with(
        'open',
        () => !knowsAnswers && navigator.onLine && host.hasReason(which),
      )
      .with('failed', () => host.hasReason('form'))
      .otherwise(() => host.hasReason(which))
  }

  /** The new password that the server has refused, as far as anybody can tell. */
  const findRefusedPassword = (current: Press): HTMLInputElement | null => {
    const canBeRefused =
      current.outcome === 'refused' || current.outcome === 'answered'
    if (!canBeRefused || current.kind !== 'form') return null
    const password = host.findNewPassword()
    return password && !current.typed.has(password) ? password : null
  }

  /** Says what nobody else has said about a request that has ended. */
  const decideEnded = (current: Press, now: number): number => {
    const isSafariAnswer = current.outcome === 'answered'
    const sayAt =
      Math.max(current.stoppedAt ?? 0, current.doneAt ?? 0) +
      (isSafariAnswer ? YES_MOVES_ON_WITHIN_MS : ANSWER_WITHIN_MS)
    if (now < sayAt) return sayAt
    if (current.stoppedAt === null) {
      // An answer can bring a second request with it, which nobody has answered yet.
      if (current.outcome !== 'lost') return waitForSlow(current, now)
      say('stuck', current)
      return Infinity
    }
    if (isAnsweredByOldReason(current)) return endQuietly(current)
    const password = findRefusedPassword(current)
    if (password) {
      endQuietly(current)
      host.refusePassword(current, password)
      return Infinity
    }
    // It may just as well have been a yes, whose next page is on its way.
    if (isSafariAnswer) return decideAccepted(current, now)
    say(
      match(current)
        .with(
          { outcome: P.union('refused', 'failed') },
          () => 'refused' as const,
        )
        .otherwise(({ kind }) => kind),
      current,
    )
    return Infinity
  }

  /** The form goes with the next page. When it stays, the page has lost a request of its own. */
  const decideAccepted = (current: Press, now: number): number =>
    current.kind === 'code' || current.button?.isConnected === false
      ? endQuietly(current)
      : waitForSlow(current, now)

  /** Says what is known at this moment, or returns when to look again. */
  const decide = (current: Press, now: number): number => {
    if (isAnswerShown(current)) return letAnswerSpeak(current, now)
    if (isProofAsked(current, now)) return now + ANSWER_WITHIN_MS
    const isQuiet = current.isUnasked && current.outcome === 'open'
    if (current.isOver || isQuiet) return Infinity
    // Between two steps nothing is there to speak of.
    if (host.readStep() === '') {
      const goneAt = current.at + SLOW_AFTER_MS
      if (now < goneAt) return goneAt
      host.clearReport()
      return Infinity
    }
    if (current.outcome === 'accepted') return decideAccepted(current, now)
    return isUnderWay(current)
      ? decideUnderWay(current, now)
      : decideEnded(current, now)
  }

  const judge = (): void => {
    clearTimeout(timer)
    const current = press
    if (!current) return
    const now = performance.now()
    const step = host.readStep()
    // A reason that went away and comes back is a new answer.
    const reasons = host.readReasons()
    for (const place of current.reasons.keys())
      if (!reasons.has(place)) current.reasons.delete(place)
    // A title that is gone for a moment is no next step.
    if (step !== '' && step !== current.step) current.hasNextStep = true
    if (hasNewReason(current)) current.reasonAt ??= now
    // Before the answer an old mistake is still in the page, and says nothing about the new words.
    const answerAt = knowsAnswers
      ? Math.min(
          current.doneAt ?? Infinity,
          current.reasonAt ?? Infinity,
          current.hasNextStep ? now - ANSWER_SETTLES_MS : Infinity,
        )
      : 0
    const settleAt =
      Math.max(current.stoppedAt ?? Infinity, answerAt) + ANSWER_SETTLES_MS
    if (now >= settleAt) settle(current)
    const next = Math.min(
      decide(current, now),
      current.isSettled ? Infinity : settleAt,
    )
    if (Number.isFinite(next)) timer = setTimeout(judge, next - now)
  }

  const requests =
    typeof PerformanceObserver === 'undefined'
      ? null
      : new PerformanceObserver((list) => {
          if (!press) return
          // An earlier request says nothing about this press.
          const since =
            press.at -
            match(press)
              .with({ isUnasked: true }, () => STEP_BEFORE_REQUEST_MS)
              .with({ isExact: true }, () => 1)
              .otherwise(() => PRESS_BEFORE_TURN_MS)
          for (const entry of list.getEntries()) {
            if (
              !(entry instanceof PerformanceResourceTiming) ||
              !FORM_REQUEST.test(entry.name) ||
              entry.startTime < since ||
              // The end of an older request can be told later than the one of a newer.
              entry.startTime < press.requestAt
            )
              continue
            press.requestAt = entry.startTime
            // The words were about a request that seemed lost, and this one has ended after all.
            if (press.hasWords) {
              press.hasWords = false
              press.isOver = false
              host.clearReport()
            }
            press.outcome = match(
              knowsStatus ? entry.responseStatus : undefined,
            )
              .with(undefined, () => 'answered' as const)
              .with(0, () => 'lost' as const)
              .with(400, 422, () => 'refused' as const)
              // Clerk asks for a proof then, and sends the same once more.
              .with(401, () => 'open' as const)
              .with(P.number.gte(400), () => 'failed' as const)
              .otherwise(() => 'accepted' as const)
            press.doneAt = press.outcome === 'open' ? null : performance.now()
          }
          judge()
        })
  requests?.observe({ type: 'resource' })

  const begin: PressWatch['begin'] = (
    button,
    { isExact, isUnasked = false },
  ) => {
    const now = performance.now()
    press = {
      button,
      kind: host.readKind(button),
      isUnasked,
      isExact,
      at: now,
      waitsSince: now,
      step: host.readStep(),
      reasons: new Map(host.readReasons()),
      outcome: 'open',
      doneAt: null,
      requestAt: 0,
      hasNextStep: false,
      reasonAt: null,
      turnedAt: null,
      stoppedAt: now,
      focusAtPress: document.activeElement,
      focusAtStop: document.activeElement,
      isSettled: false,
      hasWords: false,
      isOver: false,
      isPasswordRefused: false,
      typed: new WeakSet(),
      hasTyped: false,
    }
    host.clearReport()
    judge()
  }

  return {
    current: () => press,
    begin,
    follow: (isTurning, button): void => {
      if (isTurning) {
        // A button that begins to turn belongs to the press before, as long as nothing came of that one.
        const isSame =
          press !== null &&
          (press.stoppedAt === null ||
            (!press.isOver &&
              press.outcome === 'open' &&
              !press.hasNextStep &&
              press.reasonAt === null &&
              press.kind === host.readKind(button)))
        if (!isSame) begin(button, { isExact: false })
        if (press) {
          if (press.stoppedAt !== null) press.turnedAt = performance.now()
          press.stoppedAt = null
          press.button = button ?? press.button
        }
      } else if (press?.stoppedAt === null) {
        press.stoppedAt = performance.now()
        press.focusAtStop = document.activeElement
        press.isSettled = false
      }
      judge()
    },
    forget: (): void => {
      press = null
      clearTimeout(timer)
      host.clearReport()
    },
    stop: (): void => {
      press = null
      clearTimeout(timer)
      requests?.disconnect()
    },
  }
}
