'use client'

import { useClerk, useSignIn, useUser } from '@clerk/nextjs'
import Link from 'next/link'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useMounted } from '@/hooks/use-mounted'

import { answeredSignIn, finish, openGoogle } from './authAnswers'
import { AuthField } from './AuthField'
import {
  AUTH_LINK_CLASS,
  AuthButton,
  AuthMessage,
  AuthStep,
  GoogleChoice,
  isAskedFor,
  ServiceTrouble,
  useLastWay,
} from './AuthParts'
import {
  describeAuthError,
  describeGoogleError,
  NO_ANSWER,
  NO_PASSWORD,
  type AuthReason,
} from './authReasons'
import {
  checkSignUpField,
  keepsRule,
  PASSWORD_REMARK,
  SIGN_UP_NOTES,
} from './checkSignUpField'
import { CodeStep, noteSending, type SentCode } from './CodeStep'
import { FinishStep } from './FinishStep'
import { stopMacSignIn } from './macSignIn'
import { forgetNames, handOverNames, type TypedNames } from './typedNames'
import { useAsk } from './useAsk'
import { useFormSteps } from './useFormSteps'
import { useReasons } from './useReasons'

/** What the code is for. Each one is another question to Clerk. */
type CodeFor = 'sign-in' | 'new-browser' | 'new-password'

type Step =
  | { name: 'start' }
  | { name: 'code'; codeFor: CodeFor; address: string; sent: SentCode }
  | { name: 'new-password' }
  | { name: 'finish'; title: string; reason?: AuthReason }
  /** The new password is sent, and no answer came. */
  | { name: 'unsure' }

/** The names of the two buttons that send a code. "Sign in" has a name of its own, so only the pressed one waits. */
const SENDS = {
  'sign-in': 'send-sign-in-code',
  'new-password': 'send-reset-code',
} as const

/** What belongs to a press on "Sign in": the password, the code for a new browser, and the way in. */
const SIGN_IN: readonly string[] = ['sign-in', 'send', 'finish']

/** What belongs to a press on "Save and sign in". The service could ask for a code behind it. */
const SAVE: readonly string[] = ['new-password', 'send', 'finish']

/** The words of the code step: what the code proves, and what the button does. */
const CODES = {
  'sign-in': {
    purpose: 'It signs you in without the password.',
    action: 'Sign in',
    help: 'code-sign-in',
  },
  'new-browser': {
    purpose:
      'This browser is new for your account, so the password alone is not enough.',
    action: 'Sign in',
    help: 'code-new-browser',
  },
  'new-password': {
    purpose: 'Then you set a new password.',
    count: 'Step 1 of 2',
    action: 'Continue',
    help: 'code-reset',
  },
} as const

/** Shortens what Clerk shows of an address that the person did not type.
 * @example shorten('c*********************@e******.com') // => 'c•••@e•••.com'
 */
function shorten(address: string): string {
  return address.replace(/\*+/g, '•••')
}

/** Clerk's name for the way in which a code is used.
 * @example readStrategy('new-browser') // => 'email_code'
 */
const readStrategy = (codeFor: CodeFor): string =>
  codeFor === 'new-password' ? 'reset_password_email_code' : 'email_code'

/** Finds the address that a code goes to, as far as the person may see it.
 *
 * An account can have more than one. For a sign-in by code Clerk takes the typed one, and for the other codes the
 * first one of the account, whatever was typed.
 * @param typed - What was sent as the address or the username.
 * @example findMailbox([{ strategy: 'email_code', safeIdentifier: 'h***@e***.com' }], 'sign-in', 'hana_k') // => 'h•••@e•••.com'
 */
function findMailbox(
  factors: readonly { strategy: string }[],
  codeFor: CodeFor,
  typed: string,
): string {
  const addresses = factors.flatMap((each) =>
    each.strategy === readStrategy(codeFor) &&
    'safeIdentifier' in each &&
    typeof each.safeIdentifier === 'string'
      ? [each.safeIdentifier]
      : [],
  )
  // Clerk keeps them in small letters.
  const isTaken =
    codeFor === 'sign-in' && addresses.includes(typed.toLowerCase())
  if (typed.includes('@') && (isTaken || addresses.length < 2)) return typed
  return addresses[0] === undefined ? 'your address' : shorten(addresses[0])
}

/**
 * The sign-in: an address and a password on one screen, and the ways for somebody who has no password at hand.
 *
 * It is our own form on Clerk's documented calls. Clerk's form asked for the two one after the other, and had
 * words, colors and steps that we could only paint over. What only Clerk knows how to ask, such as a second
 * factor, stays with Clerk's form; see `AuthPage`.
 * @param nextPath - Where somebody goes after the sign-in.
 * @param googleReturn - Where Google sends people back to when something is still missing.
 * @param macState - The sign-in that the Mac app waits for, when the app opened this page.
 * @param names - What was typed in the other form, or before a reload.
 * @param signUpHref - The other form.
 * @param onDone - Takes the person to the next page.
 * @param onLeave - Takes the person to a step that only Clerk's form has.
 * @example
 * <SignInForm nextPath="/home" googleReturn="/login/sso-callback" names={{}} signUpHref="/sign-up" … />
 */
export function SignInForm({
  nextPath,
  googleReturn,
  macState,
  names,
  signUpHref,
  onDone,
  onLeave,
}: {
  nextPath: string
  googleReturn: string
  macState: string | null
  names: TypedNames
  signUpHref: string
  onDone: (url: string) => void
  onLeave: (path: string) => void
}) {
  const clerk = useClerk()
  const { signIn } = useSignIn()
  const { isLoaded } = useUser()
  const isMounted = useMounted()
  const asks = useAsk()
  const { ask, asking } = asks
  const { reasonFor, show, correct, checkLeft } = useReasons(['identifier'])
  const [googleReason, setGoogleReason] = useState<AuthReason>()
  const { step, goTo, goBack, keep, resume } = useFormSteps<Step>(
    { name: 'start' },
    {
      isAsking: asking !== null,
      onLeave: asks.leave,
      readAttempt: () => signIn.id,
      findStep: () => readOpenStep(signIn),
    },
  )
  /** What stood in the first field, for the way back to it. */
  const [identifier, setIdentifier] = useState(
    names.emailAddress ?? names.username ?? '',
  )
  const formRef = useRef<HTMLFormElement>(null)
  const googleRef = useRef<HTMLButtonElement>(null)
  const signInRef = useRef<HTMLButtonElement>(null)
  const codeRef = useRef<HTMLButtonElement>(null)
  const forgotRef = useRef<HTMLButtonElement>(null)
  const lastWay = useLastWay()

  useCycleEffect(() => {
    if (!isLoaded) return
    resume()
    // Google sends somebody who says no back to this page, and only Clerk knows why.
    const error = signIn.firstFactorVerification?.error
    if (!error) return
    setGoogleReason(describeGoogleError(error))
    // It is said once. Clerk would repeat it after every reload.
    void signIn.create({})
  }, [isLoaded])

  /** Takes the finished sign-in to its page.
   * @param title - What is done already, for the case that this last step gets lost.
   */
  const finishUp = async (title: string): Promise<void> => {
    const reasons = await ask(
      'finish',
      finish(signIn, nextPath, ({ url, hasTask }) =>
        hasTask ? onLeave('/login/tasks') : onDone(url),
      ),
    )
    if (reasons === null) return
    const last: Step = { name: 'finish', title, reason: reasons[0] }
    // Without a reason somebody has gone back meanwhile.
    if (reasons.length > 0) goTo(last)
    else keep(last)
  }
  /** Goes on after a step that worked: to the next page, to a code, or to Clerk's form.
   * @param done - What is done by now, as a title.
   * @param typed - What was sent as the address or the username. The field can hold something else by now.
   */
  const goOn = async (
    done: string,
    typed = '',
  ): Promise<AuthReason[] | null> => {
    switch (signIn.status) {
      case 'complete':
        await finishUp(done)
        return null
      case 'needs_client_trust': {
        const factors = signIn.supportedSecondFactors
        if (!factors.some(({ strategy }) => strategy === 'email_code')) {
          onLeave('/login/client-trust')
          return null
        }
        const lost = await ask(
          'send',
          answeredSignIn(signIn, async () => resend('new-browser')),
        )
        // Who stopped the waiting stays here, because nobody knows whether the code left.
        if (lost?.length === 0) return lost
        goTo({
          name: 'code',
          codeFor: 'new-browser',
          address: findMailbox(factors, 'new-browser', typed),
          sent: noteSending(lost),
        })
        return null
      }
      case 'needs_second_factor':
        onLeave('/login/factor-two')
        return null
      case 'needs_new_password':
        goTo({ name: 'new-password' })
        return null
      default:
        return describeAuthError(null)
    }
  }

  const readField = (name: string): string =>
    new FormData(formRef.current ?? undefined).get(name)?.toString() ?? ''
  const readIdentifier = (): string => readField('identifier').trim()
  /** What stands in the form at a press, so that its answer is not said about something else. */
  const readFields = (): { identifier: string; password: string } => ({
    identifier: readField('identifier'),
    password: readField('password'),
  })

  /** Finds what is missing before anything is sent.
   * @param isForCode - A code needs no password.
   */
  const findMissing = (isForCode: boolean): AuthReason[] => {
    const typed = readIdentifier()
    const rule = checkSignUpField('identifier', typed)
    return [
      ...(typed === '' || rule !== null
        ? [
            {
              field: 'identifier' as const,
              code: 'missing',
              text:
                rule ??
                (isForCode
                  ? 'Type your address here first. We send the code to it.'
                  : 'Type your email address or username.'),
            },
          ]
        : []),
      ...(!isForCode && readField('password') === ''
        ? [
            {
              field: 'password' as const,
              code: 'missing',
              text: 'Type your password.',
            },
          ]
        : []),
    ]
  }
  /** Starts a press: takes the old reasons away, and says what is missing.
   * @returns What stands in the first field, or null when the press ends here.
   */
  const start = (isForCode: boolean): string | null => {
    if (asking !== null) return null
    asks.forgetStop()
    setGoogleReason(undefined)
    const missing = findMissing(isForCode)
    show(missing, formRef.current)
    if (missing.length > 0) return null
    const typed = readIdentifier()
    setIdentifier(typed)
    return typed
  }

  const signInWithPassword = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    const typed = start(false)
    if (typed === null) return
    const fields = readFields()
    const { password } = fields
    const reasons =
      (await ask(
        'sign-in',
        answeredSignIn(signIn, async () =>
          signIn.password({ identifier: typed, password }),
        ),
      )) ?? (await goOn('Your password is right', typed))
    if (reasons) show(reasons, formRef.current, fields)
  }

  /** Sends a code in place of the password. */
  const sendCode = async (codeFor: keyof typeof SENDS): Promise<void> => {
    const typed = start(true)
    if (typed === null) return
    const fields = readFields()
    const reasons = await ask(
      SENDS[codeFor],
      answeredSignIn(signIn, async () => signIn.create({ identifier: typed })),
      answeredSignIn(signIn, async () => resend(codeFor)),
    )
    if (reasons) {
      const isWithoutPassword =
        codeFor === 'new-password' &&
        reasons[0]?.code === 'factor_not_found' &&
        signIn.supportedFirstFactors.every(
          ({ strategy }) => strategy !== 'password',
        )
      show(isWithoutPassword ? [NO_PASSWORD] : reasons, formRef.current, fields)
      return
    }
    goTo({
      name: 'code',
      codeFor,
      address: findMailbox(signIn.supportedFirstFactors, codeFor, typed),
      sent: noteSending(reasons),
    })
  }

  const resend = async (codeFor: CodeFor): Promise<{ error: unknown }> => {
    if (codeFor === 'new-browser') return signIn.mfa.sendEmailCode()
    return codeFor === 'sign-in'
      ? signIn.emailCode.sendCode()
      : signIn.resetPasswordEmailCode.sendCode()
  }
  const verify = async (
    codeFor: CodeFor,
    code: string,
  ): Promise<{ error: unknown }> => {
    if (codeFor === 'new-browser') return signIn.mfa.verifyEmailCode({ code })
    return codeFor === 'sign-in'
      ? signIn.emailCode.verifyCode({ code })
      : signIn.resetPasswordEmailCode.verifyCode({ code })
  }

  const goToGoogle = async (): Promise<void> => {
    if (asking !== null) return
    show([], null)
    setGoogleReason(undefined)
    const reasons = await ask(
      'google',
      openGoogle(clerk, 'sign-in', { returnTo: googleReturn, nextPath }),
    )
    setGoogleReason(reasons?.[0])
  }

  if (step.name === 'code') {
    const { codeFor } = step
    return (
      <CodeStep
        key={codeFor}
        address={step.address}
        {...CODES[codeFor]}
        asks={asks}
        sent={step.sent}
        onVerify={async (code) =>
          (await ask(
            'code',
            answeredSignIn(signIn, async () => verify(codeFor, code)),
          )) ?? (await goOn('Your code is right'))
        }
        onSend={async () =>
          ask(
            'send',
            answeredSignIn(signIn, async () => resend(codeFor)),
          )
        }
        onSentChange={(sent) => keep({ ...step, sent })}
        backLabel="Back to the sign-in"
        onBack={goBack}
      />
    )
  }

  if (step.name === 'new-password')
    return (
      <NewPasswordStep
        account={signIn.identifier ?? identifier}
        asks={asks}
        onSave={async (password) => {
          const reasons = await ask(
            'new-password',
            answeredSignIn(signIn, async () =>
              signIn.resetPasswordEmailCode.submitPassword({
                password,
                signOutOfOtherSessions: true,
              }),
            ),
          )
          // The service may have taken it, so the same form would ask for a second one.
          if (reasons?.[0]?.code === NO_ANSWER) goTo({ name: 'unsure' })
          return reasons ?? goOn('Your new password is saved')
        }}
        onBack={goBack}
      />
    )

  if (step.name === 'unsure')
    return (
      <AuthStep
        title="We cannot tell whether your new password is saved"
        help="new-password"
        sentence="There was no answer. Sign in with the new password. If it does not work, press “Forgot password?” once more."
      >
        <AuthButton type="button" isWaiting={false} onClick={goBack}>
          Back to the sign-in
        </AuthButton>
      </AuthStep>
    )

  if (step.name === 'finish')
    return (
      <FinishStep
        title={step.title}
        help="sign-in"
        reason={step.reason}
        asks={asks}
        onFinish={() => void finishUp(step.title)}
      >
        <button type="button" className={AUTH_LINK_CLASS} onClick={goBack}>
          Start again
        </button>
      </FinishStep>
    )

  /** Says a reason of the password, or one of the whole form at the button that was pressed.
   * @param presses - What belongs to that button, or the name of the field.
   */
  const say = (presses: readonly string[] | 'password'): ReactNode => {
    const reason =
      presses === 'password'
        ? reasonFor('password')
        : presses.includes(asks.pressed ?? '')
          ? reasonFor(null)
          : undefined
    return reason ? (
      <Refusal
        reason={reason}
        // The pressed button goes away with its message, and the one of the page says what happens.
        onCode={(codeFor) => {
          const button = codeFor === 'sign-in' ? codeRef : forgotRef
          button.current?.focus()
          void sendCode(codeFor)
        }}
        onGoogle={() => {
          googleRef.current?.focus()
          void goToGoogle()
        }}
      />
    ) : null
  }
  const unknown = reasonFor('identifier')
  const isBlocked = asking !== null
  return (
    <AuthStep
      isFirst
      help="sign-in"
      title="Sign in to CoreLive Dashboard"
      sentence={
        macState === null
          ? 'See what you finished on your Mac. CoreLive for Mac works without an account.'
          : 'CoreLive on your Mac opens again when you are signed in.'
      }
    >
      <ServiceTrouble />
      <GoogleChoice
        asks={asks}
        reason={googleReason?.text}
        buttonRef={googleRef}
        onPress={() => void goToGoogle()}
      />
      <form
        ref={formRef}
        noValidate
        // Nothing that somebody types may ever stand in the address, whoever sends the form.
        method="post"
        onInput={(event) => {
          forgetNames()
          correct(event)
        }}
        onBlur={checkLeft}
        onSubmit={(event) => void signInWithPassword(event)}
      >
        <AuthField
          name="identifier"
          label="Email address or username"
          autoComplete="username"
          inputMode="email"
          defaultValue={identifier}
          reason={
            unknown?.code === 'form_identifier_not_found' ? (
              <>
                No account has this{' '}
                {identifier.includes('@') ? 'address' : 'username'}. Check it,
                or{' '}
                <OtherForm href={signUpHref} formRef={formRef}>
                  create an account
                </OtherForm>
              </>
            ) : (
              unknown?.text
            )
          }
        />
        <div className="mt-3">
          <AuthField
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            reason={say('password')}
            news={
              <AuthMessage
                presses={[SENDS['new-password']]}
                label="Forgot password?"
                buttonRef={forgotRef}
                reason={say([SENDS['new-password']])}
                asks={asks}
                className=""
              />
            }
            action={
              <button
                ref={forgotRef}
                type="button"
                className={AUTH_LINK_CLASS}
                aria-disabled={isBlocked}
                onClick={() => void sendCode('new-password')}
              >
                {asking === SENDS['new-password']
                  ? 'Sending a code…'
                  : 'Forgot password?'}
              </button>
            }
          />
        </div>
        <div className="mt-3">
          <AuthButton
            ref={signInRef}
            // Before the scripts run, Enter would send the form as the browser does, and without an answer.
            type={isMounted ? 'submit' : 'button'}
            // A new browser needs a code first, and that is still the same press.
            isWaiting={SIGN_IN.includes(asking ?? '')}
            isAsked={isAskedFor(SIGN_IN, asks)}
            isBlocked={isBlocked}
          >
            Sign in
          </AuthButton>
          <AuthMessage
            presses={SIGN_IN}
            label="Sign in"
            buttonRef={signInRef}
            reason={say(SIGN_IN)}
            asks={asks}
          />
        </div>
      </form>
      <div className="mt-3 space-y-2 type-small text-muted-foreground pointer-coarse:space-y-0">
        <div>
          No password at hand?{' '}
          <button
            ref={codeRef}
            type="button"
            className={AUTH_LINK_CLASS}
            aria-disabled={isBlocked}
            onClick={() => void sendCode('sign-in')}
          >
            {asking === SENDS['sign-in']
              ? 'Sending a code…'
              : 'Email me a code'}
          </button>
          {lastWay === 'email_code' ? ' (last used)' : null}
          <AuthMessage
            presses={[SENDS['sign-in']]}
            label="Email me a code"
            buttonRef={codeRef}
            reason={say([SENDS['sign-in']])}
            asks={asks}
            className=""
          />
        </div>
        <p>
          No account yet?{' '}
          <OtherForm href={signUpHref} formRef={formRef}>
            Create account
          </OtherForm>
        </p>
        {macState === null ? null : (
          <p>
            Changed your mind?{' '}
            <a href={stopMacSignIn(macState)} className={AUTH_LINK_CLASS}>
              Cancel and go back to CoreLive
            </a>
          </p>
        )}
      </div>
    </AuthStep>
  )
}

/**
 * Why the sign-in was refused, with the buttons for what helps, because those of the page stand far away from it.
 * @param onCode - Sends a code, for a sign-in or for a new password.
 * @param onGoogle - Opens Google with a sign-in of its own.
 * @example <Refusal reason={NO_PASSWORD} onCode={sendCode} onGoogle={goToGoogle} />
 */
function Refusal({
  reason: { code, text },
  onCode,
  onGoogle,
}: {
  reason: AuthReason
  onCode: (codeFor: keyof typeof SENDS) => void
  onGoogle: () => void
}): ReactNode {
  const google = (
    <button type="button" className={AUTH_LINK_CLASS} onClick={onGoogle}>
      Continue with Google
    </button>
  )
  switch (code) {
    case 'form_password_incorrect':
      return (
        <>
          Wrong password. Try again, or{' '}
          <button
            type="button"
            className={AUTH_LINK_CLASS}
            onClick={() => onCode('new-password')}
          >
            set a new one
          </button>
        </>
      )
    case 'form_password_compromised':
      return (
        <>
          {text}{' '}
          <button
            type="button"
            className={AUTH_LINK_CLASS}
            onClick={() => onCode('new-password')}
          >
            Set a new one
          </button>
        </>
      )
    case NO_PASSWORD.code:
      return (
        <>
          {text} {google}, or{' '}
          <button
            type="button"
            className={AUTH_LINK_CLASS}
            onClick={() => onCode('sign-in')}
          >
            get a code by email
          </button>
        </>
      )
    case 'factor_not_found':
      return (
        <>
          {text} {google}, or use the password if you have one.
        </>
      )
    default:
      return text
  }
}

/** Finds the step that is open, in what Clerk knows of the sign-in.
 * @returns Null when the sign-in has to begin anew.
 * @example readOpenStep(signIn) // => { name: 'code', codeFor: 'sign-in', address: 'hana@example.com' }
 */
function readOpenStep(
  signIn: ReturnType<typeof useSignIn>['signIn'],
): Step | null {
  const typed = signIn.identifier ?? ''
  if (signIn.status === 'complete')
    return { name: 'finish', title: 'You are almost in' }
  if (signIn.status === 'needs_new_password') return { name: 'new-password' }
  if (
    signIn.status === 'needs_client_trust' &&
    signIn.secondFactorVerification?.strategy === 'email_code'
  )
    return {
      name: 'code',
      codeFor: 'new-browser',
      address: findMailbox(signIn.supportedSecondFactors, 'new-browser', typed),
      sent: noteSending(null),
    }
  const { strategy, status } = signIn.firstFactorVerification ?? {}
  if (signIn.status !== 'needs_first_factor' || status !== 'unverified')
    return null
  if (strategy !== 'email_code' && strategy !== 'reset_password_email_code')
    return null
  const codeFor = strategy === 'email_code' ? 'sign-in' : 'new-password'
  return {
    name: 'code',
    codeFor,
    address: findMailbox(signIn.supportedFirstFactors, codeFor, typed),
    sent: noteSending(null),
  }
}

/** The link to the sign-up, which takes the typed address along.
 * @example <OtherForm href="/sign-up" formRef={formRef}>Create account</OtherForm>
 */
function OtherForm({
  href,
  formRef,
  children,
}: {
  href: string
  formRef: { current: HTMLFormElement | null }
  children: ReactNode
}) {
  return (
    <Link
      href={href}
      className={AUTH_LINK_CLASS}
      onClick={() => handOverNames('sign-in', formRef.current)}
    >
      {children}
    </Link>
  )
}

/** The last step for somebody who forgot the password. One field is enough, because it can be shown.
 * @param account - The address or the username of the account, for a password manager.
 * @example <NewPasswordStep account="hana@example.com" asks={asks} onSave={save} onBack={goBack} />
 */
function NewPasswordStep({
  account,
  asks,
  onSave,
  onBack,
}: {
  account: string
  asks: ReturnType<typeof useAsk>
  onSave: (password: string) => Promise<AuthReason[] | null>
  onBack: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const { asking } = asks
  const { reasonFor, show, correct, checkLeft } = useReasons(['password'])
  const [isLongEnough, setIsLongEnough] = useState(false)
  const readPassword = (): string =>
    new FormData(formRef.current ?? undefined).get('password')?.toString() ?? ''
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (asking !== null) return
    const password = readPassword()
    const rule =
      password === ''
        ? 'Type a new password.'
        : checkSignUpField('password', password)
    if (rule !== null) {
      show([{ field: 'password', code: 'rule', text: rule }], formRef.current)
      return
    }
    show([], null)
    const reasons = await onSave(password)
    if (reasons) show(reasons, formRef.current, { password })
  }
  return (
    <AuthStep
      title="Set a new password"
      count="Step 2 of 2"
      help="new-password"
      sentence="It signs you in here, and signs you out everywhere else. CoreLive on your Mac keeps every line, and asks you to sign in again."
    >
      <form
        ref={formRef}
        noValidate
        method="post"
        onInput={(event) => {
          correct(event)
          setIsLongEnough(keepsRule('password', readPassword()))
        }}
        onBlur={checkLeft}
        onSubmit={(event) => void save(event)}
      >
        {/* Browsers take no `type="hidden"` for the name of an account. Without the name, a password manager can save
            the password for another one. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={account}
          readOnly
          hidden
        />
        <AuthField
          name="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          note={SIGN_UP_NOTES.password}
          remark={PASSWORD_REMARK}
          isMet={isLongEnough}
          reason={reasonFor('password')?.text}
        />
        <div className="mt-3">
          <AuthButton ref={saveRef} isWaiting={SAVE.includes(asking ?? '')}>
            Save and sign in
          </AuthButton>
          <AuthMessage
            presses={SAVE}
            label="Save and sign in"
            buttonRef={saveRef}
            reason={reasonFor(null)?.text}
            // The service can take the password after somebody has given up.
            canStop={false}
            asks={asks}
          />
        </div>
      </form>
      <p className="mt-3">
        <button type="button" className={AUTH_LINK_CLASS} onClick={onBack}>
          Back to the sign-in
        </button>
      </p>
    </AuthStep>
  )
}
