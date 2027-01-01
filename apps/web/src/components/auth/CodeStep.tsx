'use client'

import { useRef, useState, type FormEvent } from 'react'

import { useCycleEffect } from '@/hooks/use-cycle-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'

import { AuthField } from './AuthField'
import { AUTH_LINK_CLASS, AuthButton, AuthMessage, AuthStep } from './AuthParts'
import { NO_ANSWER, type AuthReason } from './authReasons'
import type { HelpTopicName } from './SignInHelp'
import type { useAsk } from './useAsk'
import { useReasons } from './useReasons'

/** An email needs some time. Whoever asks again at once gets two codes, and only the second one works. */
const NEXT_CODE_AFTER_S = 30
const DIGITS = 6

/** Takes the digits out of what somebody typed or pasted, such as "Your code: 424 242".
 * @example readDigits('Your code: 424 242') // => '424242'
 */
const readDigits = (text: string): string =>
  text.replace(/\D/g, '').slice(0, DIGITS)

/** What became of the last code: when it left, and whether it took the place of another one; or why it did not. */
export type SentCode = { at: number; isNew: boolean } | AuthReason

/** Turns the answer to a sending into what {@link CodeStep} is told. Both forms call it, and keep the result with
 * their step.
 * @param lost - The answer of {@link useAsk}; null when the code left.
 * @example noteSending(await ask('send', sendCode)) // => { at: 1798784450441, isNew: false }
 */
export const noteSending = (lost: AuthReason[] | null): SentCode =>
  lost?.[0] ?? { at: Date.now(), isNew: false }

/** The same for a new code that somebody asks for on the step itself.
 *
 * Nobody knows whether it left when they stop waiting or go back. So the half minute runs from their press then:
 * otherwise one more code could be sent, and the one that arrives would be of no use.
 * @param before - What became of the code before.
 * @param pressedAt - When somebody asked for the new one.
 * @returns After a refusal nothing has changed.
 * @example noteResending([], { at: 1798784450441, isNew: true }, 1798784490000) // => { at: 1798784490000, isNew: false }
 */
function noteResending(
  lost: AuthReason[] | null,
  before: SentCode,
  pressedAt: number,
): SentCode {
  if (lost === null) return { at: Date.now(), isNew: 'at' in before }
  return lost.length === 0 && 'at' in before
    ? { at: pressedAt, isNew: false }
    : before
}

/**
 * The step where somebody types the code from an email. Every code of the sign-in and the sign-up has it, so the
 * words, the keys and the way to a new code are the same each time.
 * @param address - Where the code went, as far as the person may see it.
 * @param purpose - Why there is a code, and what comes after it.
 * @param count - How far somebody is, such as "Step 2 of 2".
 * @param action - What the right code does, as the word on the button.
 * @param help - The questions about this code.
 * @param asks - The one way to ask Clerk, shared with the form around it.
 * @param sent - What became of the last code. When it did not leave, the step first offers to send one. The form
 * around it keeps this, because Back and Forward draw the step anew.
 * @param onVerify - Checks the code. It goes on by itself when the code is right.
 * @param onSend - Sends a new code.
 * @param onSentChange - Gets what to keep as `sent` from now on.
 * @param backLabel - Where the way back leads.
 * @example
 * <CodeStep address="hana@example.com" purpose="It proves that this address is yours." action="Create account"
 *   help="code-sign-up" asks={asks} sent={sent} onVerify={verify} onSend={send} onSentChange={keepSent}
 *   backLabel="Change the address" onBack={goBack} />
 */
export function CodeStep({
  address,
  purpose,
  count,
  action,
  help,
  asks,
  sent,
  onVerify,
  onSend,
  onSentChange,
  backLabel,
  onBack,
}: {
  address: string
  purpose: string
  count?: string
  action: string
  help: HelpTopicName
  asks: ReturnType<typeof useAsk>
  sent: SentCode
  onVerify: (code: string) => Promise<AuthReason[] | null>
  onSend: () => Promise<AuthReason[] | null>
  onSentChange: (sent: SentCode) => void
  backLabel: string
  onBack: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const verifyRef = useRef<HTMLButtonElement>(null)
  const sendRef = useRef<HTMLButtonElement>(null)
  const { asking } = asks
  const { reasonFor, show, correct } = useReasons()
  const secondsLeft = useSecondsLeft('at' in sent ? sent.at : 0)

  const verify = async (): Promise<void> => {
    if (asking !== null) return
    const field = formRef.current?.querySelector('input')
    let code = readDigits(field?.value ?? '')
    asks.forgetStop()
    if (code.length !== DIGITS) {
      show(
        [
          {
            field: 'code',
            code: 'incomplete',
            text: 'Type all 6 digits of the code.',
          },
        ],
        formRef.current,
      )
      return
    }
    show([], null)
    let reasons = await onVerify(code)
    const read = (): string => readDigits(field?.value ?? '')
    // Somebody can correct the code while it is checked. Then the reason is about a code that is gone. Without any
    // reason they have stopped or gone back, and nothing more is sent.
    while (reasons?.length && read() !== code && read().length === DIGITS) {
      code = read()
      reasons = await onVerify(code)
    }
    if (!reasons?.length) return
    show(reasons, formRef.current, { code })
    // A wrong code is of no use any more, so typing replaces it, and a new one can come at once.
    if (read() === code) field?.select()
    if (
      reasons.some(
        ({ field: name, code: reason }) =>
          name === 'code' || reason.startsWith('verification_'),
      )
    ) {
      if ('at' in sent) onSentChange({ ...sent, at: 0 })
    }
  }
  const send = async (): Promise<void> => {
    if (asking !== null || secondsLeft > 0) return
    show([], null)
    const pressedAt = Date.now()
    const reasons = await onSend()
    // Also for somebody who has gone back. Forward leads here again.
    onSentChange(noteResending(reasons, sent, pressedAt))
    if (reasons) {
      show(
        reasons.map((reason) => ({ ...reason, field: null })),
        null,
      )
      return
    }
    const field = formRef.current?.querySelector('input')
    if (!field) return
    // The code before is of no use any more.
    field.value = ''
    field.focus()
  }

  /** Says what became of a press at the button that was pressed. */
  const say = (isAboutSending: boolean): string | undefined =>
    (asks.pressed === 'send') === isAboutSending
      ? reasonFor(null)?.text
      : undefined

  const back = (
    <p>
      <button type="button" className={AUTH_LINK_CLASS} onClick={onBack}>
        {backLabel}
      </button>
    </p>
  )
  const to = <span className="font-medium text-foreground">{address}</span>

  if (!('at' in sent))
    return (
      <AuthStep
        key="unsent"
        // A lost answer says nothing about the email itself.
        title={
          sent.code === NO_ANSWER
            ? 'We cannot tell whether a code was sent'
            : 'No code was sent yet'
        }
        count={count}
        help={help}
        sentence={
          <p className="wrap-anywhere">
            {sent.code === NO_ANSWER
              ? 'Send a new one to '
              : 'You need a code from an email to '}
            {to}. {purpose}
          </p>
        }
      >
        <AuthButton
          ref={sendRef}
          type="button"
          isWaiting={asking === 'send'}
          onClick={() => void send()}
        >
          Send a code
        </AuthButton>
        <AuthMessage
          presses={['send']}
          label="Send a code"
          buttonRef={sendRef}
          reason={asks.hasStopped ? undefined : (reasonFor(null) ?? sent).text}
          asks={asks}
        />
        <div className="mt-4">{back}</div>
      </AuthStep>
    )

  return (
    <AuthStep
      key="sent"
      title="Check your email"
      count={count}
      help={help}
      sentence={
        <p className="wrap-anywhere">
          We sent a code to {to}. {purpose}
        </p>
      }
    >
      <form
        ref={formRef}
        noValidate
        // Nothing that somebody types may ever stand in the address, whoever sends the form.
        method="post"
        onInput={(event) => {
          correct(event)
          const { target } = event
          if (!(target instanceof HTMLInputElement)) return
          // Who types on behind a refused code means the next one.
          if (
            reasonFor('code') &&
            /^\d{7}$/.test(target.value) &&
            target.selectionStart === target.value.length
          )
            target.value = target.value.slice(DIGITS)
          const digits = readDigits(target.value)
          if (digits.length < DIGITS) return
          // The last digit is the press on the button, and a pasted sentence becomes its code.
          target.value = digits
          void verify()
        }}
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void verify()
        }}
      >
        <AuthField
          name="code"
          label="Code with 6 digits"
          inputMode="numeric"
          autoComplete="one-time-code"
          reason={reasonFor('code')?.text}
          // A whole code takes the place of everything that stands there.
          onPaste={({ clipboardData, currentTarget }) => {
            if (readDigits(clipboardData.getData('text')).length === DIGITS)
              currentTarget.select()
          }}
          className="h-11 font-mono text-lg tracking-[0.3em] md:text-lg"
        />
        <div className="mt-3">
          <AuthButton
            ref={verifyRef}
            isWaiting={asking === 'code' || asking === 'finish'}
            isBlocked={asking === 'send'}
          >
            {action}
          </AuthButton>
          <AuthMessage
            presses={['code', 'finish']}
            label={action}
            buttonRef={verifyRef}
            reason={say(false)}
            asks={asks}
          />
        </div>
      </form>
      <div className="mt-4 space-y-2 type-small text-muted-foreground">
        <p role="status">
          {sent.isNew
            ? 'We sent a new code. Only the newest one works.'
            : 'The code works for ten minutes. No email? Look into the spam folder too.'}
        </p>
        <div>
          <button
            ref={sendRef}
            type="button"
            className={AUTH_LINK_CLASS}
            aria-disabled={asking !== null || secondsLeft > 0}
            onClick={() => void send()}
          >
            {asking === 'send' ? 'Sending a new code…' : 'Send a new code'}
          </button>
          {secondsLeft > 0 ? (
            <>
              {' '}
              {/* Read out, every second would interrupt. */}
              <span aria-hidden="true">in {secondsLeft} s</span>
              <span className="sr-only">
                is possible half a minute after the last one
              </span>
            </>
          ) : null}
          <AuthMessage
            presses={['send']}
            label="Send a new code"
            stopped="The new code may still arrive."
            buttonRef={sendRef}
            reason={say(true)}
            asks={asks}
            className=""
          />
        </div>
        {back}
      </div>
    </AuthStep>
  )
}

/** Counts down until the next code can be sent.
 * @param sentAt - When the last code left. 0 stands for none, and for one that is of no use any more.
 * @example useSecondsLeft(Date.now()) // => 30, then 29, …
 */
function useSecondsLeft(sentAt: number): number {
  const [now, setNow] = useState(() => Date.now())
  const left = Math.max(
    0,
    Math.ceil(NEXT_CODE_AFTER_S - Math.max(0, now - sentAt) / 1_000),
  )
  // The time can change to one that is some seconds old already, see `noteResending`.
  useUpdateEffect(() => setNow(Date.now()), [sentAt])
  useCycleEffect(() => {
    if (left === 0) return
    const timer = setTimeout(() => setNow(Date.now()), 1_000)
    return (): void => clearTimeout(timer)
  }, [left, now])
  return left
}
