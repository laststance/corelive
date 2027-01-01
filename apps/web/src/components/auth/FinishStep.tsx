import { useRef } from 'react'

import { AUTH_LINK_CLASS, AuthButton, AuthMessage, AuthStep } from './AuthParts'
import type { AuthReason } from './authReasons'
import type { HelpTopicName } from './SignInHelp'
import type { useAsk } from './useAsk'

/**
 * Stands there when Clerk has taken everything, and only the last answer got lost.
 *
 * Clerk takes a code and a new password only once. So neither is asked for again, and a person learns what is done:
 * a password that they type now would be another one than the one that was saved.
 * @param title - What is done, such as "Your new password is saved".
 * @param reason - Why the last step did not work.
 * @param onFinish - Tries the last step once more. It leads on by itself.
 * @example <FinishStep title="Your account is ready" help="sign-up" asks={asks} onFinish={finish} onBack={goBack} />
 */
export function FinishStep({
  title,
  help,
  reason,
  asks,
  onFinish,
  onBack,
}: {
  title: string
  help: HelpTopicName
  reason?: AuthReason
  asks: ReturnType<typeof useAsk>
  onFinish: () => void
  onBack: () => void
}) {
  const { asking } = asks
  const buttonRef = useRef<HTMLButtonElement>(null)
  return (
    <AuthStep title={title} help={help} sentence="Only the sign-in is missing.">
      <AuthButton
        ref={buttonRef}
        type="button"
        isWaiting={asking === 'finish'}
        onClick={() => {
          if (asking === null) onFinish()
        }}
      >
        Sign in
      </AuthButton>
      <AuthMessage
        presses={['finish']}
        label="Sign in"
        buttonRef={buttonRef}
        reason={asking === null ? reason?.text : undefined}
        asks={asks}
      />
      <p className="mt-3">
        <button type="button" className={AUTH_LINK_CLASS} onClick={onBack}>
          Start again
        </button>
      </p>
    </AuthStep>
  )
}
