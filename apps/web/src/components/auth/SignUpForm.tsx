'use client'

import { useClerk, useSignUp, useUser } from '@clerk/nextjs'
import Link from 'next/link'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useMounted } from '@/hooks/use-mounted'
import { cn } from '@/lib/utils'

import { answeredSignUp, finish, openGoogle } from './authAnswers'
import { AuthField } from './AuthField'
import {
  AUTH_LINK_CLASS,
  AuthButton,
  AuthMessage,
  AuthStep,
  GoogleChoice,
  isAskedFor,
  ProofPlace,
  ServiceTrouble,
} from './AuthParts'
import {
  describeAuthError,
  describeGoogleError,
  type AuthReason,
} from './authReasons'
import {
  checkSignUpField,
  keepsRule,
  PASSWORD_REMARK,
  SIGN_UP_NOTES,
  USERNAME_REMARK,
} from './checkSignUpField'
import { CodeStep, noteSending, type SentCode } from './CodeStep'
import { FinishStep } from './FinishStep'
import { stopMacSignIn } from './macSignIn'
import { suggestUsername } from './suggestUsername'
import {
  forgetNames,
  handOverAddress,
  handOverNames,
  type TypedNames,
} from './typedNames'
import { useAsk } from './useAsk'
import { useFormSteps } from './useFormSteps'
import { useReasons } from './useReasons'

type Step =
  | { name: 'start' }
  | { name: 'code'; address: string; sent: SentCode }
  | { name: 'finish'; reason?: AuthReason }

const FIELDS = ['emailAddress', 'username', 'password'] as const

/** What belongs to a press on "Continue": the account, the code, and the way in when no code is needed. */
const CONTINUE: readonly string[] = ['sign-up', 'send', 'finish']

/** What is said about an empty field. */
const MISSING: Readonly<Record<(typeof FIELDS)[number], string>> = {
  emailAddress: 'Type your email address.',
  username: 'Type a username with 4 or more letters, digits, - or _.',
  password: 'Type a password with 8 or more characters.',
}

/**
 * The sign-up: one screen with what an account needs, and one for the code from the email.
 *
 * It is our own form on Clerk's documented calls, like {@link SignInForm}. The username is suggested from the
 * address, because Clerk asks for one and nobody wants to think of one.
 * @param nextPath - Where somebody goes after the sign-up.
 * @param googleReturn - Where Google sends people back to when something is still missing.
 * @param isAfterGoogle - Google has given the address, and only the username is missing.
 * @param macState - The sign-in that the Mac app waits for, when the app opened this page.
 * @param names - What was typed in the other form, or before a reload.
 * @param signInHref - The other form.
 * @param onDone - Takes the person to the next page.
 * @param onLeave - Takes the person to a step that only Clerk's form has.
 * @example
 * <SignUpForm nextPath="/home" googleReturn="/sign-up/sso-callback" names={{}} signInHref="/login" … />
 */
export function SignUpForm({
  nextPath,
  googleReturn,
  isAfterGoogle,
  macState,
  names,
  signInHref,
  onDone,
  onLeave,
}: {
  nextPath: string
  googleReturn: string
  isAfterGoogle: boolean
  macState: string | null
  names: TypedNames
  signInHref: string
  onDone: (url: string) => void
  onLeave: (path: string) => void
}) {
  const clerk = useClerk()
  const { signUp } = useSignUp()
  const { isLoaded } = useUser()
  const isMounted = useMounted()
  const asks = useAsk()
  const { ask, asking } = asks
  const { reasonFor, show, correct, forget, checkLeft } = useReasons(FIELDS)
  const [googleReason, setGoogleReason] = useState<AuthReason>()
  const { step, goTo, goBack, keep, resume } = useFormSteps<Step>(
    { name: 'start' },
    {
      isAsking: asking !== null,
      onLeave: asks.leave,
      readAttempt: () => signUp.id,
      findStep: () => readOpenStep(signUp),
    },
  )
  /** What stands in the fields, for their check marks and for the way back from the code. It is never kept outside
   * of this page. */
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>(names)
  const [username, setUsername] = useState({
    value: names.username ?? suggestUsername(names.emailAddress ?? '', 'first'),
    isOwn: names.username !== undefined,
  })
  const formRef = useRef<HTMLFormElement>(null)
  const continueRef = useRef<HTMLButtonElement>(null)
  const googleRef = useRef<HTMLButtonElement>(null)

  useCycleEffect(() => {
    if (!isLoaded) return
    resume()
    // Google sends somebody who says no back to this page, and only Clerk knows why.
    const error = signUp.verifications.externalAccount.error
    if (error) setGoogleReason(describeGoogleError(error))
    if (!isAfterGoogle) return
    // Somebody who opens this address without having been at Google has nothing to finish here.
    if (!signUp.missingFields.includes('username'))
      onLeave(
        // The settings of the service can ask for something that this form does not know.
        signUp.missingFields.length > 0
          ? '/sign-up/continue?form=service'
          : '/sign-up',
      )
    // Google has given the address, so nobody has to think of a name here either.
    else if (!username.isOwn)
      setUsername({
        value: suggestUsername(signUp.emailAddress ?? '', 'first'),
        isOwn: false,
      })
  }, [isAfterGoogle, isLoaded])

  const readFields = (): Record<string, string> =>
    Object.fromEntries(
      [...new FormData(formRef.current ?? undefined)].map(([name, value]) => [
        name,
        String(value),
      ]),
    )

  /** Takes the finished sign-up to its page. */
  const finishUp = async (): Promise<void> => {
    const reasons = await ask(
      'finish',
      finish(signUp, nextPath, ({ url, hasTask }) =>
        hasTask ? onLeave('/sign-up/tasks') : onDone(url),
      ),
    )
    if (reasons === null) return
    const last: Step = { name: 'finish', reason: reasons[0] }
    // Without a reason somebody has gone back meanwhile.
    if (reasons.length > 0) goTo(last)
    else keep(last)
  }
  /** Goes on after a step that worked. */
  const goOn = async (): Promise<AuthReason[] | null> => {
    if (signUp.status === 'complete') {
      await finishUp()
      return null
    }
    if (signUp.missingFields.length === 0) return describeAuthError(null)
    // The settings of the service ask for something that this form does not know.
    onLeave('/sign-up/continue?form=service')
    return null
  }
  const sendCode = answeredSignUp(signUp, async () =>
    signUp.verifications.sendEmailCode(),
  )

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (asking !== null) return
    asks.forgetStop()
    const fields = readFields()
    setTyped(fields)
    setGoogleReason(undefined)
    const wrong = FIELDS.flatMap((field) => {
      const value = fields[field]
      // After Google only one of the fields is there.
      if (value === undefined) return []
      const text =
        value === '' ? MISSING[field] : checkSignUpField(field, value)
      return text ? [{ field, code: 'rule', text }] : []
    })
    show(wrong, formRef.current)
    if (wrong.length > 0) return

    const name = (fields.username ?? '').trim()
    if (isAfterGoogle) {
      const reasons =
        (await ask(
          'sign-up',
          answeredSignUp(signUp, async () => signUp.update({ username: name })),
        )) ?? (await goOn())
      if (reasons) show(reasons, formRef.current, fields)
      return
    }
    const { password = '' } = fields
    const address = (fields.emailAddress ?? '').trim()
    const reasons = await ask(
      'sign-up',
      answeredSignUp(signUp, async () =>
        // It always begins a new sign-up. `signUp.password()` would go on with an open one, and that can belong to the
        // Google account of somebody else.
        signUp.create({
          emailAddress: address,
          username: name,
          password,
        }),
      ),
    )
    if (reasons) {
      show(reasons, formRef.current, fields)
      return
    }
    const lost = await ask('send', sendCode)
    // Who stopped the waiting stays here, because nobody knows whether the code left.
    if (lost?.length === 0) return
    goTo({ name: 'code', address, sent: noteSending(lost) })
  }

  const goToGoogle = async (): Promise<void> => {
    if (asking !== null) return
    show([], null)
    setGoogleReason(undefined)
    const reasons = await ask(
      'google',
      openGoogle(clerk, 'sign-up', { returnTo: googleReturn, nextPath }),
    )
    setGoogleReason(reasons?.[0])
  }

  /** Puts another name into the field, and the keyboard with it. */
  const takeUsername = (value: string): void => {
    setUsername({ value, isOwn: true })
    forget('username')
    formRef.current
      ?.querySelector<HTMLInputElement>('input[name="username"]')
      ?.focus()
  }

  if (step.name === 'code')
    return (
      <CodeStep
        address={step.address}
        purpose="It proves that the address is yours."
        count="Step 2 of 2"
        action="Create account"
        help="code-sign-up"
        asks={asks}
        sent={step.sent}
        onVerify={async (code) =>
          (await ask(
            'code',
            answeredSignUp(signUp, async () =>
              signUp.verifications.verifyEmailCode({ code }),
            ),
          )) ?? (await goOn())
        }
        onSend={async () => ask('send', sendCode)}
        onSentChange={(sent) => keep({ ...step, sent })}
        backLabel="Change the address"
        onBack={goBack}
      />
    )

  if (step.name === 'finish')
    return (
      <FinishStep
        title="Your account is ready"
        help="sign-up"
        reason={step.reason}
        asks={asks}
        onFinish={() => void finishUp()}
      >
        {/* The form would only refuse the address now. */}
        <Link
          href={signInHref}
          className={AUTH_LINK_CLASS}
          onClick={() => handOverAddress(signUp.emailAddress)}
        >
          Go to the sign-in
        </Link>
      </FinishStep>
    )

  const refusedName = reasonFor('username')
  // A name that the page has written itself since then keeps the rule.
  const usernameReason =
    refusedName?.code === 'rule' && keepsRule('username', username.value)
      ? undefined
      : refusedName
  const other = suggestUsername(username.value, 'other')
  const addressReason = reasonFor('emailAddress')
  return (
    <AuthStep
      // After Google it is the second one.
      isFirst={!isAfterGoogle}
      help="sign-up"
      count={isAfterGoogle ? 'Step 2 of 2' : 'Step 1 of 2'}
      title={isAfterGoogle ? 'Choose a username' : 'Create an account'}
      sentence={
        isAfterGoogle ? (
          <p className="wrap-anywhere">
            Google gave us{' '}
            <span className="font-medium text-foreground">
              {(isLoaded ? signUp.emailAddress : null) ?? 'your address'}
            </span>
            . It has no CoreLive account yet. Choose a username to create one.
          </p>
        ) : macState === null ? (
          'See your finished lines in the browser too. CoreLive for Mac works without an account.'
        ) : (
          'CoreLive on your Mac opens again when you are done.'
        )
      }
    >
      <ServiceTrouble />
      {isAfterGoogle ? null : (
        <GoogleChoice
          asks={asks}
          buttonRef={googleRef}
          reason={googleReason?.text}
          onPress={() => void goToGoogle()}
        />
      )}
      <form
        ref={formRef}
        noValidate
        // Nothing that somebody types may ever stand in the address, whoever sends the form.
        method="post"
        onInput={(event) => {
          forgetNames()
          correct(event)
          setTyped(readFields())
        }}
        onBlur={checkLeft}
        onSubmit={(event) => void submit(event)}
        className="space-y-3"
      >
        {isAfterGoogle ? null : (
          <AuthField
            name="emailAddress"
            label="Email address"
            type="email"
            autoComplete="email"
            note={SIGN_UP_NOTES.emailAddress}
            defaultValue={typed.emailAddress}
            onChange={({ target }) => {
              const value = suggestUsername(target.value, 'first')
              if (username.isOwn || value === username.value) return
              setUsername({ value, isOwn: false })
              forget('username')
            }}
            reason={
              addressReason?.code === 'form_identifier_exists' ? (
                <>
                  This address already has an account.{' '}
                  <OtherForm href={signInHref} formRef={formRef}>
                    Sign in instead
                  </OtherForm>
                </>
              ) : (
                addressReason?.text
              )
            }
          />
        )}
        <AuthField
          name="username"
          label="Username"
          autoComplete="username"
          note={SIGN_UP_NOTES.username}
          remark={USERNAME_REMARK}
          isMet={keepsRule('username', username.value)}
          value={username.value}
          onChange={({ target }) =>
            setUsername({ value: target.value, isOwn: target.value !== '' })
          }
          reason={
            usernameReason?.code === 'form_identifier_exists' && other ? (
              <>
                Someone else has this username.{' '}
                <button
                  type="button"
                  className={AUTH_LINK_CLASS}
                  onClick={() => takeUsername(other)}
                >
                  Try {other}
                </button>
              </>
            ) : (
              usernameReason?.text
            )
          }
        />
        {isAfterGoogle ? null : (
          <AuthField
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            note={SIGN_UP_NOTES.password}
            remark={PASSWORD_REMARK}
            isMet={keepsRule('password', typed.password ?? '')}
            defaultValue={typed.password}
            reason={reasonFor('password')?.text}
          />
        )}
        <div>
          <ProofPlace isHere={asks.pressed !== 'google'} asks={asks} />
          <AuthButton
            ref={continueRef}
            // Before the scripts run, Enter would send the form as the browser does, and without an answer.
            type={isMounted ? 'submit' : 'button'}
            isWaiting={CONTINUE.includes(asking ?? '')}
            isAsked={isAskedFor(CONTINUE, asks)}
            isBlocked={asking !== null}
          >
            {isAfterGoogle ? 'Create account' : 'Continue'}
          </AuthButton>
          <AuthMessage
            presses={CONTINUE}
            label={isAfterGoogle ? 'Create account' : 'Continue'}
            buttonRef={continueRef}
            reason={reasonFor(null)?.text}
            asks={asks}
          />
        </div>
      </form>
      <div className="mt-3 space-y-2 type-small text-muted-foreground pointer-coarse:space-y-0">
        <p>
          Already have an account?{' '}
          <OtherForm href={signInHref} formRef={formRef}>
            Sign in
          </OtherForm>
        </p>
        <p>
          Your lines go to the account only after you connect your Mac.{' '}
          <Link
            href="/privacy"
            target="_blank"
            // For a finger it is higher than a line, and would pull the sentence apart.
            className={cn(
              AUTH_LINK_CLASS,
              'pointer-coarse:flex pointer-coarse:w-fit',
            )}
          >
            What CoreLive keeps
            <span className="sr-only"> (opens in a new tab)</span>
          </Link>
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

/** Finds the step that is open, in what Clerk knows of the sign-up.
 * @returns Null when the sign-up has to begin anew.
 * @example readOpenStep(signUp) // => { name: 'code', address: 'hana@example.com' }
 */
function readOpenStep(
  signUp: ReturnType<typeof useSignUp>['signUp'],
): Step | null {
  if (signUp.status === 'complete') return { name: 'finish' }
  return signUp.missingFields.length === 0 &&
    signUp.emailAddress !== null &&
    signUp.verifications.emailAddress.status === 'unverified'
    ? { name: 'code', address: signUp.emailAddress, sent: noteSending(null) }
    : null
}

/** The link to the sign-in, which takes the typed names along.
 * @example <OtherForm href="/login" formRef={formRef}>Sign in</OtherForm>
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
      onClick={() => handOverNames('sign-up', formRef.current)}
    >
      {children}
    </Link>
  )
}
